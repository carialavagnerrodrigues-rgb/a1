/* ═══════════════════════════════════════════════════════════════
   ANURA — App Logic
   Conecta ao backend Express / MongoDB
═══════════════════════════════════════════════════════════════ */

'use strict';

// ══ CONFIG ══════════════════════════════════════════════════
const API = 'http://localhost:3000'; // ← Muda para o URL do teu backend

// ══ ESTADO GLOBAL ══════════════════════════════════════════
const S = {
  user:      null,
  empAtivo:  null,
  regDados:  {},
  regFotos:  { frente: null, verso: null, selfie: null },
  recUserId: null,
  depRef:    null,
};

// ══ UTILITÁRIOS ═════════════════════════════════════════════

const api = async (url, opts = {}) => {
  try {
    const res = await fetch(API + url, {
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      ...opts,
    });
    return res.json();
  } catch (e) {
    return { erro: 'Sem ligação ao servidor. Verifique a sua ligação.' };
  }
};

const sha256 = async (txt) => {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(txt));
  return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join('');
};

const fmt = (n) =>
  Number(n || 0).toLocaleString('pt-MZ', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' MT';

let toastTimer;
const toast = (msg, dur = 3200) => {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.style.display = 'block';
  requestAnimationFrame(() => el.classList.add('show'));
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    el.classList.remove('show');
    setTimeout(() => (el.style.display = 'none'), 260);
  }, dur);
};

const alerta = (id, msg, tipo = 'err') => {
  const el = document.getElementById(id);
  if (!el) return;
  el.innerHTML = msg
    ? `<div class="alert alert-${tipo}"><span class="alert-icon">${tipo === 'ok' ? '✓' : tipo === 'av' ? '⚠' : '✕'}</span>${msg}</div>`
    : '';
};

const tipoLabel = (t) =>
  ({
    deposito: 'Depósito',
    levantamento: 'Levantamento',
    emprestimo_recebido: 'Empréstimo recebido',
    pagamento_emprestimo: 'Pagamento',
    juro_mora: 'Juros mora',
  }[t] || t);

const estadoBadge = (e) => {
  const m = {
    confirmado: 'badge-ok', activo: 'badge-ok', pago: 'badge-ok',
    pendente: 'badge-pend', em_atraso: 'badge-err',
    falhado: 'badge-err', cancelado: 'badge-cinza',
  };
  return `<span class="badge ${m[e] || 'badge-cinza'}">${e}</span>`;
};

const saudacao = () => {
  const h = new Date().getHours();
  if (h < 12) return 'Bom dia';
  if (h < 18) return 'Boa tarde';
  return 'Boa noite';
};

const primeiroNome = (nome) => (nome || '').split(' ')[0] || '—';
const iniciais = (nome) => {
  const p = (nome || '').trim().split(/\s+/);
  return ((p[0]?.[0] || '') + (p[1]?.[0] || '')).toUpperCase() || '?';
};

// ══ NAVEGAÇÃO ════════════════════════════════════════════════

const ECRAS_COM_SIDEBAR = ['dashboard', 'historico', 'depositar', 'pedir-emprestimo', 'levantar', 'pagar-emprestimo', 'perfil', 'admin'];

function ir(ecra) {
  // Esconde todos
  document.querySelectorAll('[id^="ecra-"]').forEach(el => el.classList.add('hidden'));
  const el = document.getElementById('ecra-' + ecra);
  if (el) el.classList.remove('hidden');
  window.scrollTo(0, 0);

  // Layout
  const comLayout = ECRAS_COM_SIDEBAR.includes(ecra);
  document.getElementById('app-sidebar').style.display = comLayout ? '' : 'none';
  document.getElementById('app-topbar').style.display  = comLayout ? '' : 'none';
  document.getElementById('bottom-nav').style.display  = comLayout ? '' : 'none';

  // Título topbar
  const titulos = {
    dashboard: 'Início', historico: 'Histórico', depositar: 'Depositar',
    'pedir-emprestimo': 'Empréstimo', levantar: 'Levantar', 'pagar-emprestimo': 'Pagar',
    perfil: 'Perfil', admin: 'Admin',
  };
  document.getElementById('topbar-title').textContent = titulos[ecra] || 'ANURA';

  // Nav activo
  document.querySelectorAll('.nav-item, .bnav-btn').forEach(b => b.classList.remove('ativo'));
  document.querySelectorAll(`[data-ecra="${ecra}"]`).forEach(b => b.classList.add('ativo'));

  // Fechar sidebar mobile
  closeSidebar();

  // Carregar dados
  if (ecra === 'dashboard')         carregarDashboard();
  if (ecra === 'historico')         carregarHistorico('');
  if (ecra === 'perfil')            carregarPerfil();
  if (ecra === 'pagar-emprestimo')  carregarEstadoEmp();
  if (ecra === 'pedir-emprestimo')  mostrarLimite();
  if (ecra === 'levantar')          preencherSaldoLev();
  if (ecra === 'admin')             adminTab(null, 'metricas');
}

function openSidebar() {
  document.getElementById('app-sidebar').classList.add('open');
  document.getElementById('sidebar-overlay').classList.add('show');
}
function closeSidebar() {
  document.getElementById('app-sidebar').classList.remove('open');
  document.getElementById('sidebar-overlay').classList.remove('show');
}

// ══ AUTH ══════════════════════════════════════════════════════

async function fazerLogin() {
  alerta('login-alert', '');
  const tel = document.getElementById('login-tel').value.trim();
  const pin = document.getElementById('login-pin').value;
  if (!tel || !pin) return alerta('login-alert', 'Preencha todos os campos');

  const btn = document.getElementById('btn-login');
  btn.disabled = true;
  btn.innerHTML = '<span class="spin"></span> A entrar...';

  const pinH = await sha256(pin);
  const r = await api('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ telefone: tel, pinHash: pinH, password: pin }),
  });

  btn.disabled = false;
  btn.textContent = 'Entrar';

  if (!r.sucesso && !r.token) return alerta('login-alert', r.erro || 'Credenciais inválidas');

  S.user = r.utilizador || r.user || {};
  atualizarSidebarUser();
  toast('Bem-vindo! 🐸');
  ir((S.user?.isAdmin || S.user?.role === 'admin') ? 'admin' : 'dashboard');
}

async function logout() {
  await api('/api/auth/logout', { method: 'POST' });
  S.user = null;
  S.empAtivo = null;
  ir('landing');
}

function atualizarSidebarUser() {
  const nome = S.user?.nomeCompleto || S.user?.nome || 'Utilizador';
  const el = document.getElementById('sidebar-user-name');
  const av = document.getElementById('sidebar-avatar');
  if (el) el.textContent = primeiroNome(nome);
  if (av) av.textContent = iniciais(nome);
}

// ══ REGISTO ══════════════════════════════════════════════════

function reg1Seguinte() {
  alerta('reg1-alert', '');
  const nome = document.getElementById('reg-nome').value.trim();
  const bi   = document.getElementById('reg-bi').value.trim().toUpperCase();
  const tel  = document.getElementById('reg-tel').value.trim();

  ['err-nome', 'err-bi', 'err-tel'].forEach(id => {
    document.getElementById(id).textContent = '';
  });

  let ok = true;
  if (nome.split(/\s+/).filter(Boolean).length < 2) {
    document.getElementById('err-nome').textContent = 'Mínimo 2 palavras';
    ok = false;
  }
  if (!/^[0-9A-Z]{13}$/.test(bi)) {
    document.getElementById('err-bi').textContent = 'BI deve ter 13 caracteres alfanuméricos';
    ok = false;
  }
  if (!/^(84|85|86|87|82|83|80|81)\d{7}$/.test(tel)) {
    document.getElementById('err-tel').textContent = 'Formato inválido (ex: 84XXXXXXX)';
    ok = false;
  }
  if (!ok) return;

  S.regDados = { nomeCompleto: nome, nome, numeroBi: bi, telefone: tel };
  ir('registo-2');
}

function prevFoto(input, imgId, labelId, campo) {
  const file = input.files[0];
  if (!file) return;
  const img   = document.getElementById(imgId);
  const label = document.getElementById(labelId);
  const reader = new FileReader();
  reader.onload = e => {
    img.src = e.target.result;
    img.classList.remove('hidden');
    label.textContent = '✅ ' + file.name;
    S.regFotos[campo] = file;
    if (campo === 'frente' || campo === 'verso') {
      document.getElementById('btn-reg2').disabled = !(S.regFotos.frente && S.regFotos.verso);
    }
  };
  reader.readAsDataURL(file);
}

function reg2Seguinte() {
  if (!S.regFotos.frente || !S.regFotos.verso)
    return alerta('reg2-alert', 'Envie as duas fotos do BI');
  ir('registo-3');
}

async function criarConta() {
  alerta('reg3-alert', '');
  const pin  = document.getElementById('reg-pin').value;
  const pin2 = document.getElementById('reg-pin2').value;
  const termos = document.getElementById('termos').checked;

  document.getElementById('err-pin').textContent = '';
  if (pin.length < 6) { document.getElementById('err-pin').textContent = 'Mínimo 6 caracteres'; return; }
  if (pin !== pin2)    return alerta('reg3-alert', 'Passwords não coincidem');
  if (!termos)         return alerta('reg3-alert', 'Aceite os Termos e Condições');

  const btn = document.getElementById('btn-criar');
  btn.disabled = true;
  btn.innerHTML = '<span class="spin"></span> A criar...';

  let fotoBiFrente, fotoBiVerso, fotoSelfie;
  const toB64 = (f) => new Promise((res, rej) => {
    const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(f);
  });
  if (S.regFotos.frente) fotoBiFrente = await toB64(S.regFotos.frente);
  if (S.regFotos.verso)  fotoBiVerso  = await toB64(S.regFotos.verso);
  if (S.regFotos.selfie) fotoSelfie   = await toB64(S.regFotos.selfie);

  const body = {
    ...S.regDados,
    password: pin,
    pinHash: await sha256(pin),
    confirmarPinHash: await sha256(pin),
    aceitouTermos: true,
    ...(fotoBiFrente && { fotoBiFrente, fotoBiVerso, fotoSelfie }),
  };

  const r = await api('/api/auth/registar', { method: 'POST', body: JSON.stringify(body) });
  btn.disabled = false;
  btn.textContent = 'Criar conta';

  if (!r.sucesso && !r.token) return alerta('reg3-alert', r.erro || 'Erro ao criar conta');

  if (r.userId) {
    S.user = { id: r.userId };
    ir('otp');
    iniciarContagemOTP();
  } else {
    atualizarSidebarUser();
    toast('Conta criada! Bem-vindo 🐸');
    ir('dashboard');
  }
}

// ══ OTP ══════════════════════════════════════════════════════

function otpNext(el, idx, pfx = 'otp') {
  if (el.value && idx < 5) document.getElementById(pfx + (idx + 1))?.focus();
  if (!el.value && idx > 0) document.getElementById(pfx + (idx - 1))?.focus();
}
const lerOTP = (pfx) => [0, 1, 2, 3, 4, 5].map(i => document.getElementById(pfx + i)?.value || '').join('');

let otpTimer;
function iniciarContagemOTP() {
  let s = 60;
  const btn = document.getElementById('btn-reenviar');
  const cnt = document.getElementById('contador-otp');
  if (btn) btn.disabled = true;
  clearInterval(otpTimer);
  otpTimer = setInterval(() => {
    s--;
    if (cnt) cnt.textContent = s > 0 ? `(${s}s)` : '';
    if (s <= 0) { clearInterval(otpTimer); if (btn) btn.disabled = false; }
  }, 1000);
}

async function verificarOTP() {
  alerta('otp-alert', '');
  const otp = lerOTP('otp');
  if (otp.length < 6) return alerta('otp-alert', 'Introduza o código completo');
  const r = await api('/api/auth/verificar-otp', {
    method: 'POST',
    body: JSON.stringify({ userId: S.user?.id, otp }),
  });
  if (!r.sucesso) return alerta('otp-alert', r.erro);
  atualizarSidebarUser();
  toast('Conta verificada! 🎉');
  ir('dashboard');
}

async function reenviarOTP() {
  const r = await api('/api/auth/reenviar-otp', { method: 'POST', body: JSON.stringify({ userId: S.user?.id }) });
  if (r.sucesso) { toast('Novo código enviado!'); iniciarContagemOTP(); }
  else alerta('otp-alert', r.erro);
}

// ══ RECUPERAR ACESSO ═════════════════════════════════════════

async function recPasso1() {
  alerta('rec-alert', '');
  const tel = document.getElementById('rec-tel').value.trim();
  const r = await api('/api/auth/recuperar-pin', { method: 'POST', body: JSON.stringify({ telefone: tel }) });
  if (r.erro) return alerta('rec-alert', r.erro);
  S.recUserId = r.userId;
  document.getElementById('rec-passo1').classList.add('hidden');
  document.getElementById('rec-passo2').classList.remove('hidden');
  alerta('rec-alert', r.mensagem || 'Código enviado!', 'ok');
}

async function recPasso2() {
  const otp = lerOTP('rotp');
  const r = await api('/api/auth/recuperar-pin/verificar', { method: 'POST', body: JSON.stringify({ userId: S.recUserId, otp }) });
  if (!r.sucesso) return alerta('rec-alert', r.erro);
  document.getElementById('rec-passo2').classList.add('hidden');
  document.getElementById('rec-passo3').classList.remove('hidden');
}

async function recPasso3() {
  const pin  = document.getElementById('rec-pin').value;
  const pin2 = document.getElementById('rec-pin2').value;
  if (pin !== pin2)  return alerta('rec-alert', 'Passwords não coincidem');
  if (pin.length < 6) return alerta('rec-alert', 'Mínimo 6 caracteres');
  const r = await api('/api/auth/recuperar-pin/redefinir', {
    method: 'POST',
    body: JSON.stringify({ userId: S.recUserId, novaPassword: pin, novoPinHash: await sha256(pin) }),
  });
  if (!r.sucesso) return alerta('rec-alert', r.erro);
  toast('Password alterada! Faça login.');
  ir('login');
}

// ══ DASHBOARD ════════════════════════════════════════════════

async function carregarDashboard() {
  const r = await api('/api/auth/me');
  if (r.erro || !r.telefone) return;

  S.user = r;
  atualizarSidebarUser();

  document.getElementById('dash-saudacao').textContent = saudacao() + ',';
  document.getElementById('dash-nome').textContent = primeiroNome(r.nomeCompleto || r.nome);
  document.getElementById('dash-disp').textContent = fmt(r.saldoDisponivel);
  document.getElementById('dash-bloq').textContent = fmt(r.saldoBloqueado);

  const score = r.score || 0;
  document.getElementById('dash-score').textContent = score + '/100';
  document.getElementById('barra-score').style.width = score + '%';
  document.getElementById('dash-limite').textContent = fmt(r.limiteCreditoDisponivel || 0);

  // Empréstimo activo
  const empBox = document.getElementById('emp-activo-box');
  if (r.emprestimosActivos && r.emprestimosActivos.length > 0) {
    const emp = r.emprestimosActivos[0];
    S.empAtivo = emp;
    document.getElementById('emp-activo-info').innerHTML =
      `<div style="display:flex;justify-content:space-between;margin-bottom:.4rem">
        <span class="text-sm text-grey">Capital restante</span>
        <span class="text-mono fw-600">${fmt(emp.capitalRestante)}</span>
      </div>
      <div style="display:flex;justify-content:space-between">
        <span class="text-sm text-grey">Vencimento</span>
        <span class="text-mono">${emp.dataVencimento ? new Date(emp.dataVencimento).toLocaleDateString('pt') : '—'}</span>
      </div>`;
    empBox.classList.remove('hidden');
  } else {
    empBox.classList.add('hidden');
    S.empAtivo = null;
  }

  // Últimas transacções
  const txR = await api('/api/depositos/historico?limit=5');
  renderTransacoes(txR.transacoes || txR.historico || [], 'dash-tx-lista');
}

function renderTransacoes(txs, containerId) {
  const el = document.getElementById(containerId);
  if (!el) return;
  if (!txs || txs.length === 0) {
    el.innerHTML = '<p class="text-grey text-sm" style="padding:1rem 0">Sem movimentos registados.</p>';
    return;
  }
  el.innerHTML = txs.map(t => {
    const pos = ['deposito', 'emprestimo_recebido'].includes(t.tipo);
    const icon = pos
      ? `<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12l7 7 7-7"/></svg>`
      : `<svg viewBox="0 0 24 24"><path d="M12 19V5M5 12l7-7 7 7"/></svg>`;
    return `<div class="tx-row">
      <div class="tx-icon ${pos ? 'pos' : 'neg'}">${icon}</div>
      <div class="tx-info">
        <div class="tx-name">${tipoLabel(t.tipo)}</div>
        <div class="tx-date">${t.referencia || ''} · ${t.createdAt ? new Date(t.createdAt).toLocaleDateString('pt') : ''}</div>
      </div>
      <div class="tx-amount ${pos ? 'pos' : 'neg'}">${pos ? '+' : '-'}${fmt(t.valor)}</div>
    </div>`;
  }).join('');
}

// ══ HISTÓRICO ════════════════════════════════════════════════

async function carregarHistorico(filtro) {
  const el = document.getElementById('hist-lista');
  el.innerHTML = '<p class="text-grey text-sm">A carregar...</p>';
  const url = filtro ? `/api/depositos/historico?tipo=${filtro}` : '/api/depositos/historico';
  const r = await api(url);
  renderTransacoes(r.transacoes || r.historico || [], 'hist-lista');
}

function filtroHist(btn, tipo) {
  document.querySelectorAll('#ecra-historico .filter-tab').forEach(b => b.classList.remove('ativo'));
  btn.classList.add('ativo');
  carregarHistorico(tipo);
}

// ══ DEPÓSITOS ════════════════════════════════════════════════

async function iniciarDeposito() {
  alerta('dep-alert', '');
  const valor = parseFloat(document.getElementById('dep-valor').value);
  const metodo = document.getElementById('dep-metodo').value;
  if (!valor || valor < 10) return alerta('dep-alert', 'Valor mínimo: 10 MT');

  const btn = document.getElementById('btn-depositar');
  btn.disabled = true;
  btn.innerHTML = '<span class="spin"></span> A processar...';

  const r = await api('/api/depositos/iniciar', { method: 'POST', body: JSON.stringify({ valor, metodo }) });
  btn.disabled = false;
  btn.textContent = 'Iniciar depósito';

  if (r.erro) return alerta('dep-alert', r.erro);
  S.depRef = r.referencia || r.ref;

  document.getElementById('dep-instrucoes').classList.remove('hidden');
  document.getElementById('dep-ref-val').textContent    = r.referencia || '—';
  document.getElementById('dep-entidade-val').textContent = r.entidade || 'ANURA';
  document.getElementById('dep-valor-val').textContent  = fmt(valor);
  document.getElementById('dep-form').classList.add('hidden');
  alerta('dep-alert', 'Siga as instruções abaixo para concluir o pagamento.', 'av');
}

// ══ EMPRÉSTIMOS ══════════════════════════════════════════════

async function mostrarLimite() {
  const r = await api('/api/auth/me');
  if (!r.erro) {
    document.getElementById('emp-limite-display').textContent = fmt(r.limiteCreditoDisponivel || 0);
  }
}

function calcEmpTotal() {
  const val   = parseFloat(document.getElementById('emp-valor').value) || 0;
  const prazo = parseInt(document.getElementById('emp-prazo').value) || 30;
  const box   = document.getElementById('emp-total');
  if (!val || val < 100) { box.classList.add('hidden'); return; }

  const taxa  = prazo <= 7 ? .03 : prazo <= 14 ? .05 : prazo <= 30 ? .08 : prazo <= 60 ? .14 : .20;
  const juro  = val * taxa;
  const total = val + juro;

  box.classList.remove('hidden');
  box.innerHTML =
    `Capital: <strong>${fmt(val)}</strong><br>
     Taxa (${(taxa * 100).toFixed(0)}%): <strong>${fmt(juro)}</strong><br>
     <strong>Total a pagar: ${fmt(total)}</strong> em ${prazo} dias`;
}

async function pedirEmprestimo() {
  alerta('emp-alert', '');
  const valor  = parseFloat(document.getElementById('emp-valor').value);
  const prazo  = parseInt(document.getElementById('emp-prazo').value);
  const cart   = document.getElementById('emp-cart').value;
  if (!valor || valor < 100) return alerta('emp-alert', 'Valor mínimo: 100 MT');

  const btn = document.getElementById('btn-emp');
  btn.disabled = true;
  btn.innerHTML = '<span class="spin"></span> A processar...';

  const r = await api('/api/emprestimos/pedir', { method: 'POST', body: JSON.stringify({ valor, prazo, carteira: cart }) });
  btn.disabled = false;
  btn.textContent = 'Solicitar empréstimo';

  if (r.erro) return alerta('emp-alert', r.erro);
  toast('Empréstimo aprovado! 🎉');
  ir('dashboard');
}

async function carregarEstadoEmp() {
  const el = document.getElementById('pag-info');
  el.innerHTML = '<p class="text-grey text-sm">A carregar...</p>';
  const r = await api('/api/emprestimos/estado');

  if (!r.emprestimo) {
    el.innerHTML = '<p class="text-grey">Não tem empréstimo activo.</p>';
    document.getElementById('pag-form').classList.add('hidden');
    return;
  }
  const e = r.emprestimo;
  el.innerHTML = `
    <div class="perfil-row"><span class="perfil-row-key">Referência</span><span class="perfil-row-value text-mono text-sm">${e.referencia}</span></div>
    <div class="perfil-row"><span class="perfil-row-key">Capital restante</span><span class="perfil-row-value text-emerald">${fmt(e.capitalRestante)}</span></div>
    <div class="perfil-row"><span class="perfil-row-key">Juros mora</span><span class="perfil-row-value text-red">${fmt(e.jurosMora)}</span></div>
    <div class="perfil-row"><span class="perfil-row-key">Estado</span><span class="perfil-row-value">${estadoBadge(e.estado)}</span></div>
    <div class="perfil-row"><span class="perfil-row-key">Vencimento</span><span class="perfil-row-value text-mono">${e.dataVencimento ? new Date(e.dataVencimento).toLocaleDateString('pt') : '—'}</span></div>`;

  document.getElementById('pag-valor').value = e.capitalRestante + (e.jurosMora || 0);
  document.getElementById('pag-form').classList.remove('hidden');
}

async function pagarEmprestimo() {
  alerta('pag-alert', '');
  const valor = parseFloat(document.getElementById('pag-valor').value);
  if (!valor || valor <= 0) return alerta('pag-alert', 'Insira um valor válido');
  const r = await api('/api/emprestimos/pagar', { method: 'POST', body: JSON.stringify({ valor }) });
  if (r.erro) return alerta('pag-alert', r.erro);
  toast('Pagamento iniciado!');
  ir('dashboard');
}

// ══ LEVANTAMENTOS ════════════════════════════════════════════

async function preencherSaldoLev() {
  const r = await api('/api/auth/me');
  if (!r.erro) document.getElementById('lev-saldo-disp').textContent = fmt(r.saldoDisponivel);
}

async function iniciarLevantamento() {
  alerta('lev-alert', '');
  const valor = parseFloat(document.getElementById('lev-valor').value);
  const tel   = document.getElementById('lev-tel').value.trim();
  const cart  = document.getElementById('lev-cart').value;
  const pin   = document.getElementById('lev-pin').value;

  if (!valor || valor <= 0) return alerta('lev-alert', 'Insira um valor válido');
  if (!tel)                 return alerta('lev-alert', 'Insira o número de destino');
  if (!pin)                 return alerta('lev-alert', 'Insira a sua password');

  const pinH = await sha256(pin);
  const r = await api('/api/levantamentos/pedir', {
    method: 'POST',
    body: JSON.stringify({ valor, telefoneDestino: tel, carteira: cart, pinHash: pinH, password: pin }),
  });
  if (r.erro) return alerta('lev-alert', r.erro);
  toast('Levantamento solicitado!');
  ir('dashboard');
}

// ══ PERFIL ═══════════════════════════════════════════════════

async function carregarPerfil() {
  const r = await api('/api/auth/me');
  if (r.erro) return;
  const el = document.getElementById('perfil-info');
  el.innerHTML = `
    <div class="perfil-row"><span class="perfil-row-key">Nome</span><span class="perfil-row-value">${r.nomeCompleto || r.nome || '—'}</span></div>
    <div class="perfil-row"><span class="perfil-row-key">Telefone</span><span class="perfil-row-value text-mono">${r.telefone}</span></div>
    <div class="perfil-row"><span class="perfil-row-key">BI</span><span class="perfil-row-value text-mono">${r.numeroBi || '—'}</span></div>
    <div class="perfil-row"><span class="perfil-row-key">KYC</span><span class="perfil-row-value">${estadoBadge(r.kycStatus || 'pendente')}</span></div>
    <div class="perfil-row"><span class="perfil-row-key">Score</span><span class="perfil-row-value text-emerald fw-600">${r.score || 0}/100</span></div>
    <div class="perfil-row"><span class="perfil-row-key">Membro desde</span><span class="perfil-row-value text-mono text-sm">${r.createdAt ? new Date(r.createdAt).toLocaleDateString('pt') : '—'}</span></div>`;

  document.getElementById('notif-sms').checked = r.notificacoesSms || false;
  document.getElementById('notif-mkt').checked = r.notificacoesMarketing || false;
}

async function alterarPin() {
  alerta('pin-alert', '');
  const atual = document.getElementById('pin-atual').value;
  const novo  = document.getElementById('pin-novo').value;
  const conf  = document.getElementById('pin-conf').value;
  if (novo !== conf)   return alerta('pin-alert', 'Passwords não coincidem');
  if (novo.length < 6) return alerta('pin-alert', 'Mínimo 6 caracteres');

  const pinAtualHash = await sha256(atual);
  const novoPinHash  = await sha256(novo);
  const r = await api('/api/user/password', {
    method: 'PATCH',
    body: JSON.stringify({ passwordActual: atual, novaPassword: novo, pinAtualHash, novoPinHash, confirmarNovoPinHash: novoPinHash }),
  });
  if (!r.sucesso) return alerta('pin-alert', r.erro);
  toast(r.mensagem || 'Password alterada!');
  document.getElementById('pin-atual').value = '';
  document.getElementById('pin-novo').value  = '';
  document.getElementById('pin-conf').value  = '';
}

async function guardarNotif() {
  const r = await api('/api/user/notificacoes', {
    method: 'PUT',
    body: JSON.stringify({
      notificacoesSms: document.getElementById('notif-sms').checked,
      notificacoesMarketing: document.getElementById('notif-mkt').checked,
    }),
  });
  toast(r.sucesso ? 'Preferências guardadas' : (r.erro || 'Guardado'));
}

// ══ ADMIN ═════════════════════════════════════════════════════

function adminTab(btn, tab) {
  document.querySelectorAll('.admin-tab-btn').forEach(b => b.classList.remove('ativo'));
  if (btn) btn.classList.add('ativo');
  ['metricas', 'kyc', 'utilizadores', 'emprestimos', 'audit'].forEach(t => {
    document.getElementById('admin-' + t)?.classList.add('hidden');
  });
  document.getElementById('admin-' + tab)?.classList.remove('hidden');
  const fns = { metricas: carregarMetricas, kyc: carregarKYC, utilizadores: carregarUtilizadores, emprestimos: carregarEmprestimosAdmin, audit: carregarAudit };
  fns[tab]?.();
}

async function carregarMetricas() {
  const el = document.getElementById('admin-metricas');
  const r = await api('/api/admin/stats');
  if (r.erro) { el.innerHTML = `<div class="alert alert-err"><span class="alert-icon">✕</span>${r.erro}</div>`; return; }
  el.innerHTML = `
    <div class="metrics-grid">
      <div class="metric-card"><div class="metric-num">${r.utilizadores || 0}</div><div class="metric-desc">Utilizadores</div></div>
      <div class="metric-card"><div class="metric-num">${r.emprestimosActivos || 0}</div><div class="metric-desc">Empréstimos activos</div></div>
      <div class="metric-card"><div class="metric-num">${r.emprestimosAtraso || 0}</div><div class="metric-desc">Em atraso</div></div>
      <div class="metric-card"><div class="metric-num">${fmt(r.totalDepositado || 0)}</div><div class="metric-desc">Total depósitos</div></div>
    </div>`;
}

async function carregarKYC() {
  const el = document.getElementById('admin-kyc');
  const r = await api('/api/admin/kyc/pendentes');
  if (!r.pendentes?.length) { el.innerHTML = '<p class="text-grey">Não há KYC pendentes.</p>'; return; }
  el.innerHTML = r.pendentes.map(u => `
    <div class="kyc-card-item">
      <p class="fw-600">${u.nomeCompleto || u.nome} · <span class="text-mono text-sm">${u.telefone}</span></p>
      <p class="text-grey text-xs mt-1">${new Date(u.createdAt).toLocaleString('pt')}</p>
      <div class="kyc-fotos">
        ${u.fotoBiFrente ? `<img src="${API}/${u.fotoBiFrente}" alt="BI Frente"/>` : ''}
        ${u.fotoBiVerso  ? `<img src="${API}/${u.fotoBiVerso}"  alt="BI Verso"/>` : ''}
        ${u.fotoSelfie   ? `<img src="${API}/${u.fotoSelfie}"   alt="Selfie"/>` : ''}
      </div>
      <div class="row mt-1">
        <button class="btn btn-primary btn-sm" onclick="kycAprovar('${u._id}')">✅ Aprovar</button>
        <button class="btn btn-danger btn-sm" onclick="kycRejeitar('${u._id}')">❌ Rejeitar</button>
      </div>
    </div>`).join('');
}

async function kycAprovar(id) {
  const r = await api(`/api/admin/kyc/aprovar/${id}`, { method: 'POST' });
  toast(r.mensagem || r.erro || 'Aprovado');
  carregarKYC();
}
async function kycRejeitar(id) {
  const motivo = prompt('Motivo da rejeição:');
  if (!motivo) return;
  await api(`/api/admin/kyc/rejeitar/${id}`, { method: 'POST', body: JSON.stringify({ motivo }) });
  toast('Rejeitado');
  carregarKYC();
}

async function carregarUtilizadores() {
  const el = document.getElementById('admin-utilizadores');
  const r  = await api('/api/admin/utilizadores');
  if (!r.utilizadores?.length) { el.innerHTML = '<p class="text-grey">Sem utilizadores</p>'; return; }
  el.innerHTML = `<div class="data-table-wrap"><table>
    <thead><tr><th>Nome</th><th>Telefone</th><th>Score</th><th>Saldo</th><th>Estado</th><th>Acções</th></tr></thead>
    <tbody>${r.utilizadores.map(u => `<tr>
      <td>${u.nome || u.nomeCompleto}</td>
      <td class="text-mono text-sm">${u.telefone}</td>
      <td>${u.score}</td>
      <td class="text-mono">${fmt(u.saldoDisponivel)}</td>
      <td>${estadoBadge(u.bloqueado ? 'falhado' : 'activo')}</td>
      <td><button class="btn btn-ghost btn-sm" onclick="bloquearUser('${u._id}',${!u.bloqueado})">${u.bloqueado ? 'Activar' : 'Suspender'}</button></td>
    </tr>`).join('')}</tbody>
  </table></div>`;
}

async function bloquearUser(id, bloqueado) {
  await api(`/api/admin/utilizadores/${id}/bloquear`, { method: 'PATCH', body: JSON.stringify({ bloqueado }) });
  toast(bloqueado ? 'Conta suspensa' : 'Conta activada');
  carregarUtilizadores();
}

async function carregarEmprestimosAdmin() {
  const el = document.getElementById('admin-emprestimos');
  const r  = await api('/api/admin/emprestimos');
  if (!r.emprestimos?.length) { el.innerHTML = '<p class="text-grey">Sem empréstimos</p>'; return; }
  el.innerHTML = `<div class="data-table-wrap"><table>
    <thead><tr><th>Ref</th><th>Utilizador</th><th>Capital</th><th>Mora</th><th>Estado</th><th>Vencimento</th></tr></thead>
    <tbody>${r.emprestimos.map(e => `<tr>
      <td class="text-mono text-xs">${e.referencia}</td>
      <td>${e.userId?.nome || e.userId?.nomeCompleto || '—'}</td>
      <td class="text-mono">${fmt(e.capitalRestante)}</td>
      <td class="text-mono text-red">${fmt(e.jurosMora)}</td>
      <td>${estadoBadge(e.estado)}</td>
      <td class="text-mono text-sm">${e.dataVencimento ? new Date(e.dataVencimento).toLocaleDateString('pt') : '—'}</td>
    </tr>`).join('')}</tbody>
  </table></div>`;
}

async function carregarAudit() {
  const el = document.getElementById('admin-audit');
  const r  = await api('/api/admin/audit');
  if (!r.logs?.length) { el.innerHTML = '<p class="text-grey">Sem registos</p>'; return; }
  el.innerHTML = `<div class="data-table-wrap"><table>
    <thead><tr><th>Data</th><th>Admin</th><th>Acção</th><th>Alvo</th></tr></thead>
    <tbody>${r.logs.map(l => `<tr>
      <td class="text-mono text-xs">${new Date(l.createdAt).toLocaleString('pt')}</td>
      <td>${l.adminId?.nome || '—'}</td>
      <td><code style="font-size:.78rem;color:var(--grey)">${l.accao}</code></td>
      <td>${l.targetUserId?.nome || '—'}</td>
    </tr>`).join('')}</tbody>
  </table></div>`;
}

// ══ INIT ════════════════════════════════════════════════════

const _hideLoader = () => {
  const loader = document.getElementById('app-loader');
  if (!loader) return;
  loader.classList.add('fade-out');
  setTimeout(() => loader.remove(), 450);
};

(async () => {
  // Verifica sessão existente
  const r = await api('/api/auth/me').catch(() => ({ erro: true }));
  if (!r.erro && r.telefone) {
    S.user = r;
    atualizarSidebarUser();
    ir(r.role === 'admin' ? 'admin' : 'dashboard');
  } else {
    ir('landing');
  }
  _hideLoader();
})();

