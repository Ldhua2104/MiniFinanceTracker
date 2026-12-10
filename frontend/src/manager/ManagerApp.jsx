import { useCallback, useEffect, useState } from 'react';
import { apiRequest } from '../api/client.js';
import EmailManagement from './EmailManagement.jsx';

const isChinese = () => {
  const saved = localStorage.getItem('mini-finance.language');
  if (saved === 'en' || saved === 'zh') return saved === 'zh';
  return navigator.languages?.some((language) => language.toLowerCase().startsWith('zh')) || navigator.language?.toLowerCase().startsWith('zh');
};
const text = (zh, en) => isChinese() ? zh : en;

function ErrorMessage({ children }) {
  return children ? <p className="manager-error" role="alert">{children}</p> : null;
}

function LanguageToggle({ language, onToggle }) {
  return <button type="button" className="manager-language-toggle" onClick={onToggle} aria-label={language === 'zh' ? 'Switch to English' : '\u5207\u6362\u5230\u7b80\u4f53\u4e2d\u6587'}>
    {language === 'zh' ? 'English' : '\u4e2d\u6587'}
  </button>;
}

function Login({ onLogin, language, onToggleLanguage }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const response = await apiRequest('/auth/login', { method: 'POST', body: JSON.stringify({ email, password }) });
      if (response.data?.role !== 'admin') {
        await apiRequest('/auth/logout', { method: 'POST' }).catch(() => {});
        throw new Error(text('\u6b64\u5165\u53e3\u4ec5\u9650\u7ba1\u7406\u5458\u4f7f\u7528\u3002', 'This entry is for administrators only.'));
      }
      onLogin(response.data);
    } catch (cause) {
      setError(cause.message || text('\u767b\u5f55\u5931\u8d25\uff0c\u8bf7\u68c0\u67e5\u90ae\u7bb1\u548c\u5bc6\u7801\u3002', 'Sign in failed. Check your email and password.'));
    } finally { setBusy(false); }
  }

  return <main className="manager-login-wrap">
    <LanguageToggle language={language} onToggle={onToggleLanguage} />
    <form className="manager-login-card" onSubmit={submit}>
      <div className="manager-brand-mark">M</div>
      <p className="manager-eyebrow">MINT FINANCE · MANAGER</p>
      <h1>{text('\u7ba1\u7406\u5458\u767b\u5f55', 'Manager sign in')}</h1>
      <p className="manager-muted">{text('\u4f7f\u7528\u7ba1\u7406\u5458\u8d26\u53f7\u8fdb\u5165\u7ba1\u7406\u63a7\u5236\u53f0\u3002', 'Sign in with an administrator account to continue.')}</p>
      <label>{text('\u90ae\u7bb1', 'Email')}<input type="email" autoComplete="username" required value={email} onChange={(event) => setEmail(event.target.value)} /></label>
      <label>{text('\u5bc6\u7801', 'Password')}<input type="password" autoComplete="current-password" required value={password} onChange={(event) => setPassword(event.target.value)} /></label>
      <ErrorMessage>{error}</ErrorMessage>
      <button className="manager-primary" disabled={busy}>{busy ? text('\u6b63\u5728\u767b\u5f55\u2026', 'Signing in…') : text('\u767b\u5f55\u7ba1\u7406\u53f0', 'Sign in to manager')}</button>
    </form>
  </main>;
}

function MetricCard({ label, value, caption }) {
  return <article className="manager-metric-card"><span>{label}</span><strong>{Number(value).toLocaleString()}</strong><small>{caption}</small></article>;
}

function TrendChart({ id, title, description, rows = [], color, emptyLabel }) {
  const width = 820;
  const height = 248;
  const left = 42;
  const right = 12;
  const top = 16;
  const bottom = 34;
  const plotWidth = width - left - right;
  const plotHeight = height - top - bottom;
  const max = Math.max(1, ...rows.map((row) => row.count));
  const points = rows.map((row, index) => ({
    ...row,
    x: left + (rows.length <= 1 ? plotWidth / 2 : (index / (rows.length - 1)) * plotWidth),
    y: top + plotHeight - (row.count / max) * plotHeight
  }));
  const line = points.map((point, index) => `${index ? 'L' : 'M'} ${point.x} ${point.y}`).join(' ');
  const area = points.length ? `${line} L ${points.at(-1).x} ${top + plotHeight} L ${points[0].x} ${top + plotHeight} Z` : '';
  const ticks = [0, Math.ceil(max / 2), max];
  const dateIndexes = [...new Set([0, Math.floor((rows.length - 1) / 3), Math.floor(((rows.length - 1) * 2) / 3), rows.length - 1])];
  const hasActivity = rows.some((row) => row.count > 0);

  return <article className="manager-chart-card">
    <div className="manager-chart-heading"><div><h2>{title}</h2><p>{description}</p></div><span className="manager-chart-key"><i style={{ background: color }} />{title}</span></div>
    {!hasActivity ? <div className="manager-chart-empty">{emptyLabel}</div> : <div className="manager-chart-plot">
      <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-labelledby={`${id}-title ${id}-desc`}>
        <title id={`${id}-title`}>{title}</title><desc id={`${id}-desc`}>{description}</desc>
        {ticks.map((tick, index) => {
          const y = top + plotHeight - (tick / max) * plotHeight;
          return <g key={`${id}-tick-${index}`}><line x1={left} x2={width - right} y1={y} y2={y} className="manager-chart-gridline" /><text x={left - 10} y={y + 4} textAnchor="end" className="manager-chart-axis-label">{tick}</text></g>;
        })}
        <path d={area} fill={`url(#${id}-fill)`} />
        <defs><linearGradient id={`${id}-fill`} x1="0" x2="0" y1="0" y2="1"><stop offset="0%" stopColor={color} stopOpacity=".18" /><stop offset="100%" stopColor={color} stopOpacity="0" /></linearGradient></defs>
        <path d={line} pathLength="1" fill="none" stroke={color} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
        {points.map((point, index) => dateIndexes.includes(index) ? <g key={`${id}-${point.date}`}><circle cx={point.x} cy={point.y} r="4" fill={color} /><text x={point.x} y={height - 7} textAnchor={index === 0 ? 'start' : index === points.length - 1 ? 'end' : 'middle'} className="manager-chart-date">{point.date.slice(5)}</text></g> : null)}
      </svg>
    </div>}
  </article>;
}

function AccountManagement() {
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState('all');
  const [emailVerification, setEmailVerification] = useState('all');
  const [page, setPage] = useState(1);
  const [rows, setRows] = useState([]);
  const [pagination, setPagination] = useState({ pages: 1, total: 0 });
  const [loading, setLoading] = useState(false);
  const [workingId, setWorkingId] = useState('');
  const [error, setError] = useState('');
  const [auditRows, setAuditRows] = useState([]);
  const [auditPage, setAuditPage] = useState(1);
  const [auditPagination, setAuditPagination] = useState({ pages: 1, total: 0 });
  const [auditLoading, setAuditLoading] = useState(false);
  const [auditError, setAuditError] = useState('');

  const loadUsers = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams({ q: query, status, emailVerification, page: String(page), pageSize: '25' });
      const result = await apiRequest(`/admin/users?${params}`);
      setRows(result.data || []);
      setPagination(result.meta?.pagination || { pages: 1, total: 0 });
    } catch (cause) { setError(cause.message || text('\u65e0\u6cd5\u8bfb\u53d6\u8d26\u53f7\u5217\u8868\u3002', 'Could not load accounts.')); }
    finally { setLoading(false); }
  }, [query, status, emailVerification, page]);

  const loadAuditLogs = useCallback(async () => {
    setAuditLoading(true);
    setAuditError('');
    try {
      const params = new URLSearchParams({ page: String(auditPage), pageSize: '10' });
      const result = await apiRequest(`/admin/users/audit-logs?${params}`);
      setAuditRows(result.data || []);
      setAuditPagination(result.meta?.pagination || { pages: 1, total: 0 });
    } catch (cause) { setAuditError(cause.message || text('\u65e0\u6cd5\u8bfb\u53d6\u7ba1\u7406\u64cd\u4f5c\u8bb0\u5f55\u3002', 'Could not load administrator activity.')); }
    finally { setAuditLoading(false); }
  }, [auditPage]);

  useEffect(() => {
    const timer = window.setTimeout(loadUsers, 250);
    return () => window.clearTimeout(timer);
  }, [loadUsers]);

  useEffect(() => {
    loadAuditLogs();
  }, [loadAuditLogs]);

  async function toggleStatus(account) {
    const nextStatus = account.status === 'active' ? 'disabled' : 'active';
    const confirmation = nextStatus === 'disabled'
      ? text(`\u505c\u7528\u8d26\u53f7 ${account.username}\uff1f\u8be5\u8d26\u53f7\u7684\u73b0\u6709\u4f1a\u8bdd\u5c06\u5931\u6548\u3002`, `Disable account ${account.username}? Its active sessions will be revoked.`)
      : text(`\u91cd\u65b0\u542f\u7528\u8d26\u53f7 ${account.username}\uff1f`, `Re-enable account ${account.username}?`);
    if (!window.confirm(confirmation)) return;
    setWorkingId(account.id);
    try {
      await apiRequest(`/admin/users/${account.id}/status`, { method: 'PATCH', body: JSON.stringify({ status: nextStatus }) });
      await loadUsers();
      await loadAuditLogs();
    } catch (cause) { setError(cause.message || text('\u66f4\u65b0\u8d26\u53f7\u72b6\u6001\u5931\u8d25\u3002', 'Could not update account status.')); }
    finally { setWorkingId(''); }
  }

  return <section className="manager-content manager-accounts-content">
    <div className="manager-section-heading"><div><h2>{text('\u7528\u6237\u8d26\u53f7', 'Member accounts')}</h2><p>{text('\u6309\u7528\u6237\u540d\u3001\u90ae\u7bb1\u6216\u8d26\u53f7 ID \u641c\u7d22\u3002\u90ae\u7bb1\u4ec5\u663e\u793a\u8131\u654f\u7ed3\u679c\uff1b\u4e0d\u5c55\u793a\u8d22\u52a1\u6570\u636e\u3002', 'Search by username, email, or account ID. Emails are masked; financial data is not shown.')}</p></div></div>
    <div className="manager-user-tools">
      <input aria-label={text('\u641c\u7d22\u7528\u6237', 'Search users')} placeholder={text('\u8f93\u5165\u7528\u6237\u540d\u3001\u90ae\u7bb1\u6216\u8d26\u53f7 ID', 'Username, email, or account ID')} value={query} onChange={(event) => { setPage(1); setQuery(event.target.value); }} />
      <select aria-label={text('\u8d26\u53f7\u72b6\u6001', 'Account status')} value={status} onChange={(event) => { setPage(1); setStatus(event.target.value); }}><option value="all">{text('\u5168\u90e8\u72b6\u6001', 'All statuses')}</option><option value="active">{text('\u6b63\u5e38', 'Active')}</option><option value="disabled">{text('\u5df2\u505c\u7528', 'Disabled')}</option></select>
      <select aria-label={text('\u90ae\u7bb1\u9a8c\u8bc1\u72b6\u6001', 'Email verification status')} value={emailVerification} onChange={(event) => { setPage(1); setEmailVerification(event.target.value); }}><option value="all">{text('\u6240\u6709\u90ae\u7bb1\u72b6\u6001', 'All verification states')}</option><option value="verified">{text('\u5df2\u9a8c\u8bc1', 'Verified')}</option><option value="unverified">{text('\u672a\u9a8c\u8bc1', 'Unverified')}</option></select>
    </div>
    <ErrorMessage>{error}</ErrorMessage>
    <div className="manager-table-wrap"><table className="manager-users-table"><thead><tr><th>{text('\u7528\u6237\u540d', 'Username')}</th><th>{text('\u7cfb\u7edf\u8d26\u53f7 ID', 'System account ID')}</th><th>{text('\u90ae\u7bb1', 'Email')}</th><th>{text('\u90ae\u7bb1\u9a8c\u8bc1', 'Email verification')}</th><th>{text('\u6ce8\u518c\u65f6\u95f4', 'Registered')}</th><th>{text('\u72b6\u6001 / \u64cd\u4f5c', 'Status / action')}</th></tr></thead><tbody>
      {rows.map((account) => <tr key={account.id}><td>{account.username}</td><td><code>{account.id}</code></td><td>{account.maskedEmail || '—'}</td><td><span className={`manager-status ${account.emailVerified ? 'active' : 'disabled'}`}>{account.emailVerified ? text('\u5df2\u9a8c\u8bc1', 'Verified') : text('\u672a\u9a8c\u8bc1', 'Unverified')}</span></td><td>{account.createdAt ? new Date(account.createdAt).toLocaleDateString(isChinese() ? 'zh-CN' : 'en-US') : '—'}</td><td className="manager-user-actions"><span className={`manager-status ${account.status}`}>{account.status === 'active' ? text('\u6b63\u5e38', 'Active') : text('\u5df2\u505c\u7528', 'Disabled')}</span><button className={account.status === 'active' ? 'manager-danger-button' : 'manager-outline-button'} disabled={workingId === account.id} onClick={() => toggleStatus(account)}>{workingId === account.id ? '…' : account.status === 'active' ? text('\u505c\u7528', 'Disable') : text('\u542f\u7528', 'Enable')}</button></td></tr>)}
      {!loading && rows.length === 0 && <tr><td className="manager-empty" colSpan="6">{text('\u6ca1\u6709\u5339\u914d\u7684\u8d26\u53f7\u3002', 'No matching accounts.')}</td></tr>}
      {loading && <tr><td className="manager-empty" colSpan="6">{text('\u6b63\u5728\u52a0\u8f7d\u2026', 'Loading…')}</td></tr>}
    </tbody></table></div>
    <div className="manager-pagination"><span>{text('\u8d26\u53f7\u603b\u6570', 'Total accounts')}: {pagination.total}</span><div><button className="manager-outline-button" disabled={page <= 1 || loading} onClick={() => setPage((value) => value - 1)}>{text('\u4e0a\u4e00\u9875', 'Previous')}</button><span>{page} / {Math.max(1, pagination.pages)}</span><button className="manager-outline-button" disabled={page >= pagination.pages || loading} onClick={() => setPage((value) => value + 1)}>{text('\u4e0b\u4e00\u9875', 'Next')}</button></div></div>
    <section className="manager-audit-card">
      <div className="manager-section-heading"><div><h2>{text('\u7ba1\u7406\u5458\u64cd\u4f5c\u8bb0\u5f55', 'Administrator activity')}</h2><p>{text('\u8bb0\u5f55\u8d26\u53f7\u505c\u7528\u548c\u91cd\u65b0\u542f\u7528\u64cd\u4f5c\uff0c\u5305\u542b\u64cd\u4f5c\u8005\u3001\u76ee\u6807\u8d26\u53f7\u53ca\u53d8\u66f4\u65f6\u95f4\u3002', 'Records account disable and re-enable actions, including the administrator, target account, and time.')}</p></div><button className="manager-outline-button" disabled={auditLoading} onClick={loadAuditLogs}>{auditLoading ? '…' : text('\u5237\u65b0\u8bb0\u5f55', 'Refresh log')}</button></div>
      <ErrorMessage>{auditError}</ErrorMessage>
      <div className="manager-table-wrap"><table className="manager-users-table manager-audit-table"><thead><tr><th>{text('\u65f6\u95f4', 'Time')}</th><th>{text('\u64cd\u4f5c\u7ba1\u7406\u5458', 'Administrator')}</th><th>{text('\u76ee\u6807\u8d26\u53f7', 'Target account')}</th><th>{text('\u72b6\u6001\u53d8\u66f4', 'Status change')}</th></tr></thead><tbody>
        {auditRows.map((log) => <tr key={log.id}><td>{log.createdAt ? new Date(log.createdAt).toLocaleString(isChinese() ? 'zh-CN' : 'en-US') : '—'}</td><td>{log.actorUsername}<small className="manager-audit-id">{log.actorUserId}</small></td><td>{log.targetUsername}<small className="manager-audit-id">{log.targetUserId}</small></td><td><span className={`manager-status ${log.newStatus}`}>{log.previousStatus === 'active' ? text('\u6b63\u5e38', 'Active') : text('\u5df2\u505c\u7528', 'Disabled')} → {log.newStatus === 'active' ? text('\u6b63\u5e38', 'Active') : text('\u5df2\u505c\u7528', 'Disabled')}</span></td></tr>)}
        {!auditLoading && auditRows.length === 0 && <tr><td className="manager-empty" colSpan="4">{text('\u6682\u65e0\u7ba1\u7406\u5458\u64cd\u4f5c\u8bb0\u5f55\u3002', 'No administrator actions recorded.')}</td></tr>}
        {auditLoading && <tr><td className="manager-empty" colSpan="4">{text('\u6b63\u5728\u52a0\u8f7d\u2026', 'Loading…')}</td></tr>}
      </tbody></table></div>
      <div className="manager-pagination"><span>{text('\u64cd\u4f5c\u8bb0\u5f55\u603b\u6570', 'Total actions')}: {auditPagination.total}</span><div><button className="manager-outline-button" disabled={auditPage <= 1 || auditLoading} onClick={() => setAuditPage((value) => value - 1)}>{text('\u4e0a\u4e00\u9875', 'Previous')}</button><span>{auditPage} / {Math.max(1, auditPagination.pages)}</span><button className="manager-outline-button" disabled={auditPage >= auditPagination.pages || auditLoading} onClick={() => setAuditPage((value) => value + 1)}>{text('\u4e0b\u4e00\u9875', 'Next')}</button></div></div>
    </section>
  </section>;
}

function Overview({ data, loading, error, onRefresh, language, onToggleLanguage }) {
  const newUsersCount = data?.registrations?.reduce((sum, row) => sum + row.count, 0) || 0;
  const activeToday = data?.activeUsers?.at(-1)?.count || 0;
  const periodLabel = data?.period ? `${data.period.startDate} - ${data.period.endDate}` : '—';
  const taskCount = (status) => data?.email?.tasks?.[status] || 0;
  const deliveryCount = (status) => data?.email?.deliveriesLast30Days?.[status] || 0;

  return <>
    <header className="manager-topbar">
      <div><p className="manager-eyebrow">MINT FINANCE · MANAGER</p><h1>{text('\u7cfb\u7edf\u6982\u89c8', 'System overview')}</h1></div>
      <div className="manager-topbar-actions"><LanguageToggle language={language} onToggle={onToggleLanguage} /><button className="manager-outline-button" disabled={loading} onClick={onRefresh}>{loading ? text('\u6b63\u5728\u5237\u65b0\u2026', 'Refreshing…') : text('\u5237\u65b0\u6570\u636e', 'Refresh data')}</button></div>
    </header>
    <section className="manager-content">
      <div className="manager-period-label">{periodLabel}</div>
      <ErrorMessage>{error}</ErrorMessage>
      <div className="manager-metric-grid">
        <MetricCard label={text('\u8fd1 30 \u5929\u65b0\u6ce8\u518c', 'New registrations · 30 days')} value={newUsersCount} caption={text('\u6309\u6ce8\u518c\u65e5\u671f\u7edf\u8ba1', 'Grouped by registration date')} />
        <MetricCard label={text('\u4eca\u65e5\u6d3b\u8dc3\u7528\u6237', 'Active users today')} value={activeToday} caption={text('\u5f53\u5929\u767b\u5f55\u6216\u6253\u5f00\u8fc7\u5e94\u7528', 'Signed in or opened the app today')} />
        <MetricCard label={text('\u5f85\u5904\u7406\u90ae\u4ef6\u4efb\u52a1', 'Open email tasks')} value={taskCount('scheduled') + taskCount('paused')} caption={text(`\u5931\u8d25 ${taskCount('failed')} · \u5df2\u5b8c\u6210 ${taskCount('completed')}`, `${taskCount('failed')} failed · ${taskCount('completed')} completed`)} />
        <MetricCard label={data?.email?.webhookConfigured ? text('\u8fd1 30 \u5929\u786e\u8ba4\u9001\u8fbe', 'Confirmed deliveries · 30 days') : text('\u8fd1 30 \u5929\u670d\u52a1\u5546\u5df2\u63a5\u53d7', 'Provider accepted · 30 days')} value={data?.email?.webhookConfigured ? deliveryCount('delivered') : deliveryCount('accepted') + deliveryCount('sent')} caption={text(`\u5931\u8d25 ${deliveryCount('failed')} · \u8df3\u8fc7 ${deliveryCount('skipped')}`, `${deliveryCount('failed')} failed · ${deliveryCount('skipped')} skipped`)} />
      </div>
      {data && <div className="manager-chart-grid">
        <TrendChart id="registrations" title={text('\u6bcf\u65e5\u6ce8\u518c\u7528\u6237', 'Daily registrations')} description={text('\u8fd1 30 \u5929\u6bcf\u5929\u65b0\u5efa\u7684\u666e\u901a\u8d26\u53f7\u6570\u3002', 'New member accounts created per day over the last 30 days.')} rows={data.registrations} color="#527f63" emptyLabel={text('\u6b64\u65f6\u95f4\u6bb5\u5185\u6ca1\u6709\u65b0\u6ce8\u518c\u3002', 'No registrations in this period.')} />
        <TrendChart id="active-users" title={text('\u6bcf\u65e5\u6d3b\u8dc3\u7528\u6237', 'Daily active users')} description={text('\u5f53\u5929\u767b\u5f55\u6216\u6253\u5f00\u8fc7\u5df2\u8ba4\u8bc1\u5e94\u7528\u7684\u666e\u901a\u8d26\u53f7\u6570\uff1b\u4e0d\u8bfb\u53d6\u4ea4\u6613\u6216\u5176\u4ed6\u8d22\u52a1\u6570\u636e\u3002', 'Member accounts that signed in or opened the authenticated app that day. No finance data is read.')} rows={data.activeUsers} color="#a18d66" emptyLabel={text('\u6b64\u65f6\u95f4\u6bb5\u5185\u6682\u65e0\u6d3b\u52a8\u8bb0\u5f55\u3002', 'No activity recorded in this period.')} />
      </div>}
      {data && <section className="manager-service-status" aria-label={text('\u670d\u52a1\u72b6\u6001', 'Service status')}><h2>{text('\u670d\u52a1\u72b6\u6001', 'Service status')}</h2><div className="manager-service-status-grid">
        <div><span>{text('\u6570\u636e\u5e93', 'Database')}</span><strong className={data.services?.database === 'connected' ? 'is-healthy' : 'is-unavailable'}>{data.services?.database === 'connected' ? text('\u5df2\u8fde\u63a5', 'Connected') : text('\u672a\u8fde\u63a5', 'Disconnected')}</strong></div>
        <div><span>{text('\u90ae\u4ef6\u670d\u52a1\u914d\u7f6e', 'Email provider')}</span><strong className={data.email?.configured ? 'is-healthy' : 'is-unavailable'}>{data.email?.configured ? text('\u5df2\u914d\u7f6e', 'Configured') : text('\u672a\u914d\u7f6e', 'Not configured')}</strong></div>
        <div><span>{text('\u90ae\u4ef6\u4efb\u52a1\u5904\u7406\u5668', 'Email task worker')}</span><strong className={data.email?.worker?.running ? 'is-healthy' : 'is-unavailable'}>{data.email?.worker?.running ? text('\u8fd0\u884c\u4e2d', 'Running') : text('\u672a\u8fd0\u884c', 'Stopped')}</strong><small>{data.email?.worker?.processing ? text('\u6b63\u5728\u5904\u7406\u4efb\u52a1', 'Processing a task') : text('\u7a7a\u95f2', 'Idle')}</small></div>
      </div></section>}
    </section>
  </>;
}

function AccessDenied({ onSwitch, language, onToggleLanguage }) {
  return <main className="manager-login-wrap"><LanguageToggle language={language} onToggle={onToggleLanguage} /><section className="manager-login-card"><div className="manager-brand-mark">M</div><h1>{text('\u65e0\u6743\u8bbf\u95ee', 'Access denied')}</h1><p className="manager-muted">{text('\u5f53\u524d\u8d26\u53f7\u4e0d\u662f\u7ba1\u7406\u5458\u8d26\u53f7\u3002', 'This account does not have administrator access.')}</p><button className="manager-outline-button" onClick={onSwitch}>{text('\u5207\u6362\u8d26\u53f7', 'Switch account')}</button></section></main>;
}

export default function ManagerApp() {
  const [state, setState] = useState({ loading: true, user: null });
  const [language, setLanguage] = useState(() => isChinese() ? 'zh' : 'en');
  const [section, setSection] = useState('overview');
  const [data, setData] = useState(null);
  const [loadingData, setLoadingData] = useState(false);
  const [error, setError] = useState('');

  function toggleLanguage() {
    const nextLanguage = language === 'zh' ? 'en' : 'zh';
    localStorage.setItem('mini-finance.language', nextLanguage);
    setLanguage(nextLanguage);
  }

  const loadOverview = useCallback(async () => {
    setLoadingData(true);
    setError('');
    try {
      const result = await apiRequest('/admin/overview');
      setData(result.data);
    } catch (cause) { setError(cause.message || text('\u65e0\u6cd5\u8bfb\u53d6\u6982\u89c8\u6570\u636e\u3002', 'Could not load aggregate metrics.')); }
    finally { setLoadingData(false); }
  }, []);

  useEffect(() => {
    apiRequest('/auth/me').then(({ data: user }) => setState({ loading: false, user }))
      .catch(() => setState({ loading: false, user: null }));
  }, []);
  useEffect(() => { if (state.user?.role === 'admin') loadOverview(); }, [state.user, loadOverview]);

  async function logout() {
    await apiRequest('/auth/logout', { method: 'POST' }).catch(() => {});
    setData(null);
    setState({ loading: false, user: null });
  }

  if (state.loading) return <main className="manager-loading"><LanguageToggle language={language} onToggle={toggleLanguage} />{text('\u6b63\u5728\u9a8c\u8bc1\u7ba1\u7406\u5458\u8eab\u4efd\u2026', 'Checking administrator access…')}</main>;
  if (state.user?.role === 'admin') return <div className="manager-shell">
    <aside className="manager-sidebar">
      <div className="manager-sidebar-brand"><span className="manager-brand-mark">M</span><div><b>MINT FINANCE</b><small>{text('\u7ba1\u7406\u63a7\u5236\u53f0', 'MANAGER')}</small></div></div>
      <nav className="manager-navigation" aria-label={text('\u7ba1\u7406\u5bfc\u822a', 'Management navigation')}>
        <button className={section === 'overview' ? 'active' : ''} onClick={() => setSection('overview')}><span>01</span>{text('\u6982\u89c8', 'Overview')}</button>
        <button className={section === 'accounts' ? 'active' : ''} onClick={() => setSection('accounts')}><span>02</span>{text('\u8d26\u53f7\u7ba1\u7406', 'Accounts')}</button>
        <button className={section === 'emails' ? 'active' : ''} onClick={() => setSection('emails')}><span>03</span>{text('\u90ae\u4ef6\u4efb\u52a1', 'Email tasks')}</button>
      </nav>
      <div className="manager-sidebar-foot"><span>{text('\u7ba1\u7406\u5458\u4f1a\u8bdd', 'Administrator session')}</span><button className="manager-quiet-button" onClick={logout}>{text('\u9000\u51fa\u767b\u5f55', 'Sign out')}</button></div>
    </aside>
    <main className="manager-main">
      {section === 'overview' ? <Overview data={data} loading={loadingData} error={error} onRefresh={loadOverview} language={language} onToggleLanguage={toggleLanguage} /> : section === 'accounts' ? <><header className="manager-topbar"><div><p className="manager-eyebrow">MINT FINANCE · MANAGER</p><h1>{text('\u8d26\u53f7\u7ba1\u7406', 'Account management')}</h1></div><LanguageToggle language={language} onToggle={toggleLanguage} /></header><AccountManagement /></> : <><header className="manager-topbar"><div><p className="manager-eyebrow">MINT FINANCE · MANAGER</p><h1>{text('\u90ae\u4ef6\u4efb\u52a1', 'Email tasks')}</h1></div><LanguageToggle language={language} onToggle={toggleLanguage} /></header><EmailManagement /></>}
    </main>
  </div>;
  if (state.user) return <AccessDenied onSwitch={logout} language={language} onToggleLanguage={toggleLanguage} />;
  return <Login onLogin={(user) => setState({ loading: false, user })} language={language} onToggleLanguage={toggleLanguage} />;
}
