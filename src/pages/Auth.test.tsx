// @vitest-environment jsdom
// Login: só entrada (acesso por convite). Convite, recuperação e "Esqueci minha senha" não dependem da aba Cadastrar.
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ signIn: vi.fn(), user: null }) }));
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

afterEach(() => { cleanup(); window.history.replaceState(null, '', '/'); });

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
