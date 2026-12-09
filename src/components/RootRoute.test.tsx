// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';

const auth = { user: null as unknown, loading: false };
const master = { isMasterAdmin: false };
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => auth }));
vi.mock('@/contexts/MasterAdminContext', () => ({ useMasterAdmin: () => master }));
vi.mock('@/hooks/use-role', () => ({ useRole: () => ({ role: 'admin', roleResolved: true }) }));
vi.mock('@/pages/Landing', () => ({ default: () => <div>LANDING</div> }));

import { RootRoute } from './RootRoute';

beforeEach(() => { auth.user = null; auth.loading = false; master.isMasterAdmin = false; });
afterEach(() => cleanup());

const renderAt = (hostname: string) =>
  render(
    <MemoryRouter initialEntries={['/']}>
      <Routes>
        <Route path="/" element={<RootRoute hostname={hostname} />} />
        <Route path="/auth" element={<div>TELA DE LOGIN</div>} />
        <Route path="/dashboard" element={<div>DASHBOARD</div>} />
        <Route path="/master" element={<div>PAINEL MASTER</div>} />
      </Routes>
    </MemoryRouter>,
  );

describe('RootRoute por domínio', () => {
  it.each(['app.classcash.com.br', 'class-cash-tan.vercel.app', 'APP.CLASSCASH.COM.BR:443'])('visitante em %s vai para o login', (h) => {
    renderAt(h);
    expect(screen.getByText('TELA DE LOGIN')).toBeTruthy();
    expect(screen.queryByText('LANDING')).toBeNull();
  });

  it.each(['classcash.com.br', 'www.classcash.com.br', 'localhost', 'class-cash-git-x-matheusgocas-projects.vercel.app', 'app.classcash.com.br.evil.com'])('visitante em %s continua na LP', (h) => {
    renderAt(h);
    expect(screen.getByText('LANDING')).toBeTruthy();
    expect(screen.queryByText('TELA DE LOGIN')).toBeNull();
  });

  it('usuário logado nos hosts do app, previews e localhost: dashboard (navegação interna)', () => {
    auth.user = { id: 'u1' };
    for (const h of ['app.classcash.com.br', 'class-cash-tan.vercel.app', 'localhost']) {
      cleanup();
      renderAt(h);
      expect(screen.getByText('DASHBOARD')).toBeTruthy();
    }
  });

  it('master logado vai para /master', () => {
    auth.user = { id: 'u1' };
    master.isMasterAdmin = true;
    renderAt('app.classcash.com.br');
    expect(screen.getByText('PAINEL MASTER')).toBeTruthy();
  });

  it('enquanto a sessão carrega, não mostra nada nem redireciona (não perde o token do link)', () => {
    auth.loading = true;
    const { container } = renderAt('app.classcash.com.br');
    expect(container.textContent).toBe('');
  });

  it('sem a prop hostname usa o host da janela (jsdom = localhost: LP)', () => {
    render(
      <MemoryRouter initialEntries={['/']}>
        <Routes>
          <Route path="/" element={<RootRoute />} />
          <Route path="/auth" element={<div>TELA DE LOGIN</div>} />
        </Routes>
      </MemoryRouter>,
    );
    expect(screen.getByText('LANDING')).toBeTruthy();
  });
});

describe('RootRoute com sessão em domínio de LP (item A)', () => {
  const renderLanding = (hostname: string, replace: (url: string) => void) =>
    render(
      <MemoryRouter initialEntries={['/']}>
        <Routes>
          <Route path="/" element={<RootRoute hostname={hostname} replace={replace} />} />
          <Route path="/dashboard" element={<div>DASHBOARD</div>} />
          <Route path="/master" element={<div>PAINEL MASTER</div>} />
        </Routes>
      </MemoryRouter>,
    );

  it.each(['classcash.com.br', 'www.classcash.com.br', 'WWW.ClassCash.com.br.'])('em %s: redirect absoluto para o app, sem passar por /dashboard local', (h) => {
    auth.user = { id: 'u1' };
    const replace = vi.fn();
    renderLanding(h, replace);
    expect(replace).toHaveBeenCalledTimes(1);
    expect(replace).toHaveBeenCalledWith('https://app.classcash.com.br/');
    expect(screen.queryByText('DASHBOARD')).toBeNull();
    expect(screen.queryByText('LANDING')).toBeNull();
  });

  it('master logado em classcash.com.br também vai para o app (o app decide /master)', () => {
    auth.user = { id: 'u1' };
    master.isMasterAdmin = true;
    const replace = vi.fn();
    renderLanding('classcash.com.br', replace);
    expect(replace).toHaveBeenCalledWith('https://app.classcash.com.br/');
    expect(screen.queryByText('PAINEL MASTER')).toBeNull();
  });

  it('visitante em classcash.com.br continua na LP, sem redirect', () => {
    const replace = vi.fn();
    renderLanding('classcash.com.br', replace);
    expect(replace).not.toHaveBeenCalled();
    expect(screen.getByText('LANDING')).toBeTruthy();
  });

  it('sessão carregando em classcash.com.br: nada acontece ainda', () => {
    auth.loading = true;
    auth.user = { id: 'u1' };
    const replace = vi.fn();
    renderLanding('classcash.com.br', replace);
    expect(replace).not.toHaveBeenCalled();
  });
});
