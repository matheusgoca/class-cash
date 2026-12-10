// @vitest-environment jsdom
// Login: só entrada (acesso por convite). Convite, recuperação e "Esqueci minha senha" não dependem da aba Cadastrar.
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

const session = vi.hoisted(() => ({ user: null as unknown, navigate: vi.fn() }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ signIn: vi.fn(), user: session.user }) }));
vi.mock('react-router-dom', async (original) => ({ ...(await original<typeof import('react-router-dom')>()), useNavigate: () => session.navigate }));
const mocks = vi.hoisted(() => ({
  updateUser: vi.fn().mockResolvedValue({ error: null }),
  setSession: vi.fn().mockResolvedValue({ error: null }),
  invoke: vi.fn(),
  goTo: vi.fn(),
}));
vi.mock('@/lib/navigation', () => ({ goTo: mocks.goTo }));
vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    auth: { resetPasswordForEmail: vi.fn().mockResolvedValue({ error: null }), setSession: mocks.setSession, updateUser: mocks.updateUser },
    functions: { invoke: mocks.invoke },
    rpc: vi.fn(),
  },
}));

import Auth from './Auth';

afterEach(() => { cleanup(); window.history.replaceState(null, '', '/'); session.user = null; session.navigate.mockClear(); });

const renderAuth = () => render(<MemoryRouter><Auth /></MemoryRouter>);

describe('Auth', () => {
  it('não oferece cadastro público e mostra o contato oficial', () => {
    renderAuth();
    expect(screen.queryByRole('tab', { name: /Cadastrar/ })).toBeNull();
    expect(screen.queryByText(/Cadastrar/)).toBeNull();
    expect(screen.queryByText(/crie uma nova/i)).toBeNull();
    expect(screen.getByText('Entre com sua conta')).toBeTruthy();
    const link = screen.getByRole('link', { name: 'contato@classcash.com.br' });
    expect(link.getAttribute('href')).toBe('mailto:contato@classcash.com.br');
    expect(screen.getByText(/Acesso por convite/)).toBeTruthy();
  });

  it('?mode=signup não abre cadastro: continua só com o login', () => {
    window.history.replaceState(null, '', '/auth?mode=signup');
    renderAuth();
    expect(screen.queryByLabelText('Nome Completo')).toBeNull();
    expect(screen.getByRole('button', { name: 'Entrar' })).toBeTruthy();
  });

  it('"Esqueci minha senha" continua funcionando', () => {
    renderAuth();
    fireEvent.click(screen.getByRole('button', { name: 'Esqueci minha senha' }));
    expect(screen.queryByRole('button', { name: 'Esqueci minha senha' })).toBeNull();
    expect(document.querySelector('input[type="email"]')).toBeTruthy();
  });

  it('link de convite (hash type=invite) abre a tela de definir senha', () => {
    window.history.replaceState(null, '', '/auth#access_token=a&refresh_token=b&type=invite');
    renderAuth();
    expect(screen.getByText('Bem-vindo ao Class Cash!')).toBeTruthy();
  });

  it('definir a senha do convite limpa a marca e segue para o app, sem aceitar nada por aqui', async () => {
    window.history.replaceState(null, '', '/auth#access_token=a&refresh_token=b&type=invite');
    renderAuth();
    const inputs = document.querySelectorAll<HTMLInputElement>('input[type="password"]');
    fireEvent.change(inputs[0], { target: { value: 'segredo1' } });
    fireEvent.change(inputs[1], { target: { value: 'segredo1' } });
    fireEvent.submit(inputs[0].closest('form')!);
    await waitFor(() => expect(mocks.goTo).toHaveBeenCalledWith('/'));
    expect(mocks.updateUser).toHaveBeenCalledWith({ password: 'segredo1', data: { password_pending: false } });
    expect(mocks.invoke).not.toHaveBeenCalled();
  });
});

// O servidor devolve assim um link de convite ou de recuperação que expirou ou foi substituído.
const DEAD_LINK = '/auth#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired&sb=';
const DEAD_LINK_MESSAGE = 'Este link expirou ou já foi substituído. Use o e-mail mais recente ou clique em Esqueci minha senha.';

describe('Auth: link inválido', () => {
  it('avisa em português, sem o texto da URL, e limpa o hash', () => {
    window.history.replaceState(null, '', DEAD_LINK);
    renderAuth();
    expect(screen.getByText(DEAD_LINK_MESSAGE)).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/Email link|otp_expired|access_denied/);
    expect(window.location.hash).toBe('');
    expect(window.location.pathname).toBe('/auth');
    expect(screen.getByRole('button', { name: 'Esqueci minha senha' })).toBeTruthy();
  });

  it('com sessão aberta, não redireciona por cima do aviso', () => {
    session.user = { id: 'u1' };
    window.history.replaceState(null, '', DEAD_LINK);
    renderAuth();
    expect(screen.getByText(DEAD_LINK_MESSAGE)).toBeTruthy();
    expect(session.navigate).not.toHaveBeenCalled();
  });

  it('um erro sem error_code também é tratado', () => {
    window.history.replaceState(null, '', '/auth#error_description=%3Cb%3Equalquer%3C%2Fb%3E');
    renderAuth();
    expect(screen.getByText(DEAD_LINK_MESSAGE)).toBeTruthy();
    expect(document.body.textContent).not.toContain('qualquer');
  });

  it('sem erro no hash não há aviso, e quem está logado segue para o app', () => {
    session.user = { id: 'u1' };
    renderAuth();
    expect(screen.queryByText(DEAD_LINK_MESSAGE)).toBeNull();
    expect(session.navigate).toHaveBeenCalledWith('/');
  });
});
