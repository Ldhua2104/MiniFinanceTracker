import { useCallback, useEffect, useRef, useState } from 'react';
import { apiRequest } from '../api/client.js';

const isChinese = () => {
  const saved = localStorage.getItem('mini-finance.language');
  if (saved === 'en' || saved === 'zh') return saved === 'zh';
  return navigator.languages?.some((language) => language.toLowerCase().startsWith('zh')) || navigator.language?.toLowerCase().startsWith('zh');
};
const text = (zh, en) => isChinese() ? zh : en;
const fontFamilies = [
  ['Arial, sans-serif', 'Arial'], ['Georgia, serif', 'Georgia'], ['Verdana, sans-serif', 'Verdana'],
  ['Tahoma, sans-serif', 'Tahoma'], ['Times New Roman, serif', 'Times New Roman'], ['Courier New, monospace', 'Courier New']
];
const fontSizes = [10, 12, 14, 16, 18, 20, 24, 28, 32];

function ErrorMessage({ children }) {
  return children ? <p className="manager-error" role="alert">{children}</p> : null;
}

function RichEmailEditor({ value, onChange }) {
  const editorRef = useRef(null);
  const savedRange = useRef(null);

  useEffect(() => {
    const editor = editorRef.current;
    if (editor && editor.innerHTML !== value) editor.innerHTML = value || '';
  }, [value]);

  function rememberSelection() {
    const selection = window.getSelection();
    if (selection?.rangeCount && editorRef.current?.contains(selection.anchorNode)) savedRange.current = selection.getRangeAt(0).cloneRange();
  }

  function applyInlineStyle(property, valueToApply) {
    const editor = editorRef.current;
    if (!editor) return;
    editor.focus();
    const selection = window.getSelection();
    let range = savedRange.current;
    if (selection?.rangeCount && editor.contains(selection.anchorNode)) range = selection.getRangeAt(0);
    if (!range || !editor.contains(range.startContainer)) return;
    const span = document.createElement('span');
    span.style[property] = valueToApply;
    if (range.collapsed) {
      span.textContent = '\u200b';
      range.insertNode(span);
      range.setStart(span.firstChild, 1);
      range.collapse(true);
    } else {
      span.appendChild(range.extractContents());
      range.insertNode(span);
      range.selectNodeContents(span);
      range.collapse(false);
    }
    selection?.removeAllRanges();
    selection?.addRange(range);
    savedRange.current = range.cloneRange();
    onChange(editor.innerHTML);
  }

  function format(command) {
    editorRef.current?.focus();
    const selection = window.getSelection();
    if (savedRange.current && !editorRef.current?.contains(selection?.anchorNode)) {
      selection?.removeAllRanges();
      selection?.addRange(savedRange.current);
    }
    document.execCommand(command, false);
    rememberSelection();
    onChange(editorRef.current?.innerHTML || '');
  }

  function toolbarButton(label, command, glyph) {
    return <button type="button" className="manager-editor-tool" aria-label={label} title={label} onMouseDown={(event) => event.preventDefault()} onClick={() => format(command)}>{glyph}</button>;
  }

  return <div className="manager-rich-editor">
    <div className="manager-rich-toolbar" aria-label={text('正文格式', 'Message formatting')}>
      <select aria-label={text('字体', 'Font')} defaultValue={fontFamilies[0][0]} onMouseDown={rememberSelection} onChange={(event) => applyInlineStyle('fontFamily', event.target.value)}>{fontFamilies.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select>
      <select aria-label={text('字号', 'Font size')} defaultValue="16" onMouseDown={rememberSelection} onChange={(event) => applyInlineStyle('fontSize', `${event.target.value}px`)}>{fontSizes.map((size) => <option key={size} value={size}>{size}px</option>)}</select>
      <span className="manager-editor-divider" />
      {toolbarButton(text('粗体', 'Bold'), 'bold', <strong>B</strong>)}
      {toolbarButton(text('斜体', 'Italic'), 'italic', <em>I</em>)}
      {toolbarButton(text('下划线', 'Underline'), 'underline', <u>U</u>)}
      <span className="manager-editor-divider" />
      {toolbarButton(text('项目符号列表', 'Bulleted list'), 'insertUnorderedList', '•')}
      {toolbarButton(text('编号列表', 'Numbered list'), 'insertOrderedList', '1.')}
    </div>
    <div ref={editorRef} className="manager-rich-editable" contentEditable suppressContentEditableWarning role="textbox" aria-multiline="true" aria-label={text('邮件正文', 'Email message')} data-placeholder={text('输入邮件正文…', 'Write your email…')} onInput={() => onChange(editorRef.current?.innerHTML || '')} onMouseUp={rememberSelection} onKeyUp={rememberSelection} onBlur={rememberSelection} />
  </div>;
}

function EmailRecipientPicker({ selected, onSelect }) {
  const [query, setQuery] = useState('');
  const [options, setOptions] = useState([]);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return undefined;
    const timer = window.setTimeout(async () => {
      setLoading(true);
      setError('');
      try {
        const params = new URLSearchParams({ q: query });
        const result = await apiRequest(`/admin/email-recipients?${params}`);
        setOptions(result.data || []);
      } catch (cause) { setError(cause.message || text('无法读取用户列表。', 'Could not load recipients.')); }
      finally { setLoading(false); }
    }, 180);
    return () => window.clearTimeout(timer);
  }, [open, query]);

  return <div className="manager-recipient-picker">
    <label htmlFor="manager-recipient-search">{text('收件用户', 'Recipient')}</label>
    {selected ? <div className="manager-recipient-selected"><span><strong>{selected.username}</strong><small>{selected.maskedEmail}</small></span><button type="button" className="manager-quiet-button" onClick={() => { onSelect(null); setQuery(''); setOpen(true); }}>{text('更换', 'Change')}</button></div> : <>
      <input id="manager-recipient-search" role="combobox" aria-expanded={open} aria-controls="manager-recipient-options" autoComplete="off" value={query} placeholder={text('搜索用户名或邮箱…', 'Search username or email…')} onFocus={() => setOpen(true)} onChange={(event) => { setQuery(event.target.value); setOpen(true); }} onBlur={() => window.setTimeout(() => setOpen(false), 120)} />
      {open && <div className="manager-recipient-options" id="manager-recipient-options" role="listbox">
        {loading && <p>{text('正在搜索…', 'Searching…')}</p>}
        {!loading && options.map((option) => <button type="button" role="option" aria-selected="false" key={option.id} onMouseDown={(event) => event.preventDefault()} onClick={() => { onSelect(option); setQuery(''); setOpen(false); setError(''); }}><strong>{option.username}</strong><small>{option.maskedEmail}</small></button>)}
        {!loading && !options.length && <p>{text('没有找到启用中的用户。', 'No active users found.')}</p>}
      </div>}
    </>}
    <ErrorMessage>{error}</ErrorMessage>
  </div>;
}

function localDateTimeInput(date) {
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 16);
}

function browserTimeZone() {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
}

function availableTimeZones() {
  const local = browserTimeZone();
  const common = ['UTC', 'America/Los_Angeles', 'America/Tijuana', 'America/Chicago', 'America/New_York', 'Europe/London', 'Europe/Paris', 'Asia/Shanghai', 'Asia/Tokyo', 'Australia/Sydney'];
  const supported = typeof Intl.supportedValuesOf === 'function' ? Intl.supportedValuesOf('timeZone') : common;
  return [...new Set([local, ...common, ...supported])].sort((a, b) => a === local ? -1 : b === local ? 1 : a.localeCompare(b));
}

const timeZoneOptions = availableTimeZones();

function lastDayLocalDateTime(value) {
  const [datePart, timePart] = value.split('T');
  const [year, month] = datePart.split('-').map(Number);
  const day = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return `${datePart.slice(0, 8)}${String(day).padStart(2, '0')}T${timePart}`;
}

export default function EmailManagement() {
  const [configured, setConfigured] = useState(false);
  const [tasks, setTasks] = useState([]);
  const [deliveries, setDeliveries] = useState([]);
  const [drafts, setDrafts] = useState([]);
  const [recipient, setRecipient] = useState(null);
  const [recipientError, setRecipientError] = useState('');
  const [subject, setSubject] = useState('');
  const [bodyHtml, setBodyHtml] = useState('');
  const [activePanel, setActivePanel] = useState('compose');
  const [editingDraftId, setEditingDraftId] = useState('');
  const [scheduleType, setScheduleType] = useState('once');
  const [sendNow, setSendNow] = useState(true);
  const [scheduledAt, setScheduledAt] = useState(() => localDateTimeInput(new Date(Date.now() + 10 * 60_000)));
  const [timeZone, setTimeZone] = useState(browserTimeZone);
  const [monthlyRule, setMonthlyRule] = useState('date');
  const [preview, setPreview] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const refresh = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [settingsResult, tasksResult, deliveriesResult, draftsResult] = await Promise.all([
        apiRequest('/admin/email-settings'), apiRequest('/admin/email-tasks'), apiRequest('/admin/email-deliveries'), apiRequest('/admin/email-drafts')
      ]);
      setConfigured(Boolean(settingsResult.data?.configured));
      setTasks(tasksResult.data || []);
      setDeliveries(deliveriesResult.data || []);
      setDrafts(draftsResult.data || []);
    } catch (cause) { setError(cause.message || text('无法加载邮件任务。', 'Could not load email tasks.')); }
    finally { setLoading(false); }
  }, []);

  useEffect(() => { refresh(); }, [refresh]);

  function openPreview(event) {
    event.preventDefault();
    setError('');
    if (!configured) {
      setError(text('邮件服务尚未配置，请在后端设置 RESEND_API_KEY 和 EMAIL_FROM 后重启服务。', 'Email delivery is not configured. Set RESEND_API_KEY and EMAIL_FROM in the backend and restart it.'));
      return;
    }
    if (!recipient) {
      setRecipientError(text('请先从下拉列表中选择收件用户。', 'Select a recipient from the dropdown first.'));
      return;
    }
    if (!subject.trim() || !bodyHtml.replace(/<[^>]*>/g, '').replaceAll('\u200b', '').trim()) {
      setError(text('请填写邮件主题和正文。', 'Enter both a subject and a message.'));
      return;
    }
    if (!sendNow && (!scheduledAt || Number.isNaN(new Date(scheduledAt).getTime()))) {
      setError(text('请选择有效的发送日期和时间。', 'Choose a valid send date and time.'));
      return;
    }
    let scheduledLocalAt = sendNow ? localDateTimeInput(new Date()) : scheduledAt;
    if (!sendNow && scheduleType === 'monthly' && monthlyRule === 'last-day') scheduledLocalAt = lastDayLocalDateTime(scheduledLocalAt);
    setPreview({ recipient, subject: subject.trim(), bodyHtml, scheduleType: sendNow ? 'once' : scheduleType, scheduledLocalAt, timeZone: sendNow ? browserTimeZone() : timeZone, monthlyRule, sendNow });
  }

  async function confirmQueue() {
    if (!preview) return;
    setBusy(true);
    setError('');
    try {
      await apiRequest('/admin/email-tasks', { method: 'POST', body: JSON.stringify({ recipientUserId: preview.recipient.id, subject: preview.subject, bodyHtml: preview.bodyHtml, scheduleType: preview.scheduleType, scheduledLocalAt: preview.scheduledLocalAt, timeZone: preview.timeZone, monthlyRule: preview.monthlyRule }) });
      setNotice(text('邮件任务已加入队列。', 'Email task queued.'));
      setPreview(null);
      setSubject(''); setBodyHtml(''); setRecipient(null); setEditingDraftId('');
      await refresh();
      setActivePanel('tasks');
    } catch (cause) { setError(cause.message || text('无法创建邮件任务。', 'Could not create the email task.')); setPreview(null); }
    finally { setBusy(false); }
  }

  async function saveDraft() {
    setBusy(true); setError(''); setNotice('');
    const payload = JSON.stringify({ recipientUserId: recipient?.id || '', subject, bodyHtml });
    try {
      const result = await apiRequest(editingDraftId ? `/admin/email-drafts/${editingDraftId}` : '/admin/email-drafts', { method: editingDraftId ? 'PATCH' : 'POST', body: payload });
      setEditingDraftId(result.data.id);
      setNotice(text('草稿已保存。', 'Draft saved.'));
      await refresh();
    } catch (cause) { setError(cause.message || text('无法保存草稿。', 'Could not save draft.')); }
    finally { setBusy(false); }
  }

  function openDraft(draft) {
    setEditingDraftId(draft.id);
    setSubject(draft.subject || '');
    setBodyHtml(draft.bodyHtml || '');
    setRecipient(draft.recipientUserId ? { id: draft.recipientUserId, username: draft.username || text('已选用户', 'Selected user'), maskedEmail: draft.maskedEmail || '' } : null);
    setNotice(text('草稿已载入编辑器。', 'Draft loaded into the editor.'));
    setError('');
    setActivePanel('compose');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  async function deleteDraft(draft) {
    if (!window.confirm(text(`删除“${draft.subject || '未命名草稿'}”草稿？`, `Delete the draft “${draft.subject || 'Untitled draft'}”?`))) return;
    setBusy(true);
    try {
      await apiRequest(`/admin/email-drafts/${draft.id}`, { method: 'DELETE' });
      if (editingDraftId === draft.id) { setEditingDraftId(''); setSubject(''); setBodyHtml(''); setRecipient(null); }
      await refresh();
    } catch (cause) { setError(cause.message || text('无法删除草稿。', 'Could not delete draft.')); }
    finally { setBusy(false); }
  }

  async function changeTaskStatus(task, status) {
    const confirmation = status === 'cancelled'
      ? text(`取消“${task.subject}”邮件任务？`, `Cancel the email task “${task.subject}”?`)
      : status === 'paused'
        ? text(`暂停“${task.subject}”邮件任务？`, `Pause the email task “${task.subject}”?`)
        : task.status === 'failed'
          ? text(`立即重试“${task.subject}”邮件任务？`, `Retry “${task.subject}” now?`)
          : text(`恢复“${task.subject}”邮件任务？`, `Resume the email task “${task.subject}”?`);
    if (!window.confirm(confirmation)) return;
    setBusy(true);
    try {
      await apiRequest(`/admin/email-tasks/${task.id}/status`, { method: 'PATCH', body: JSON.stringify({ status }) });
      await refresh();
    } catch (cause) { setError(cause.message || text('更新邮件任务失败。', 'Could not update the email task.')); }
    finally { setBusy(false); }
  }

  const scheduleLabel = (value) => ({ once: text('一次', 'Once'), daily: text('每天', 'Daily'), weekly: text('每周', 'Weekly'), monthly: text('每月', 'Monthly') }[value] || value);
  const stateLabel = (value) => ({ scheduled: text('已排期', 'Scheduled'), paused: text('已暂停', 'Paused'), completed: text('任务完成', 'Task complete'), failed: text('失败', 'Failed'), cancelled: text('已取消', 'Cancelled'), queued: text('队列中', 'Queued'), sending: text('发送中', 'Sending'), accepted: text('服务商已接受', 'Accepted by provider'), sent: text('服务商已接受', 'Accepted by provider'), delayed: text('投递延迟', 'Delivery delayed'), delivered: text('已送达', 'Delivered'), bounced: text('退信', 'Bounced'), complained: text('收件人投诉', 'Spam complaint'), suppressed: text('服务商已拦截', 'Suppressed'), skipped: text('已跳过', 'Skipped') }[value] || value || '—');

  return <section className="manager-content manager-email-content">
    <header className="manager-email-heading"><div><h2>{text('邮件任务', 'Email tasks')}</h2><p>{text('向单个启用用户发送邮件，或设定重复发送计划。', 'Send to one active user or schedule recurring delivery.')}</p></div><button className="manager-outline-button" disabled={loading || busy} onClick={refresh}>{text('刷新', 'Refresh')}</button></header>
    {!configured && <div className="manager-email-config-warning">{text('邮件服务未配置。请设置后端环境变量 RESEND_API_KEY 和 EMAIL_FROM，然后重启后端。', 'Email delivery is not configured. Set the backend environment variables RESEND_API_KEY and EMAIL_FROM, then restart the backend.')}</div>}
    <ErrorMessage>{error}</ErrorMessage>
    {notice && <p className="manager-email-success" role="status">{notice}</p>}
    <section className="manager-email-workspace">
      <nav className="manager-email-tabs" role="tablist" aria-label={text('邮件工作区导航', 'Email workspace navigation')}>
        <button type="button" role="tab" aria-selected={activePanel === 'compose'} className={activePanel === 'compose' ? 'active' : ''} onClick={() => setActivePanel('compose')}><span>{text('创建任务', 'Compose')}</span></button>
        <button type="button" role="tab" aria-selected={activePanel === 'drafts'} className={activePanel === 'drafts' ? 'active' : ''} onClick={() => setActivePanel('drafts')}><span>{text('草稿', 'Drafts')}</span><small>{drafts.length}</small></button>
        <button type="button" role="tab" aria-selected={activePanel === 'tasks'} className={activePanel === 'tasks' ? 'active' : ''} onClick={() => setActivePanel('tasks')}><span>{text('已排期任务', 'Scheduled tasks')}</span><small>{tasks.length}</small></button>
      </nav>
      <div className="manager-email-view" role="tabpanel">
        {activePanel === 'compose' && <form className="manager-email-form" onSubmit={openPreview}>
          <div className="manager-email-form-title"><div><h3>{editingDraftId ? text('编辑草稿', 'Edit draft') : text('创建邮件任务', 'Create an email task')}<span className="manager-email-draft-indicator">{editingDraftId ? text('草稿', 'Draft') : ''}</span></h3><p>{text('选择收件用户，撰写邮件并确认发送或排期。', 'Choose a recipient, write the message, and confirm or schedule delivery.')}</p></div><button type="button" className="manager-quiet-button" onClick={() => { setEditingDraftId(''); setRecipient(null); setSubject(''); setBodyHtml(''); setError(''); setNotice(''); }}>{text('新建', 'New')}</button></div>
          <EmailRecipientPicker selected={recipient} onSelect={(value) => { setRecipient(value); setRecipientError(''); }} />
          <label>{text('邮件主题', 'Subject')}<input maxLength="160" required value={subject} onChange={(event) => setSubject(event.target.value)} /></label>
          <div className="manager-editor-field"><span>{text('邮件正文', 'Message')}</span><RichEmailEditor value={bodyHtml} onChange={setBodyHtml} /></div>
          <div className="manager-send-mode"><label className="manager-radio-row"><input type="radio" checked={sendNow} onChange={() => setSendNow(true)} />{text('立即发送', 'Send now')}</label><label className="manager-radio-row"><input type="radio" checked={!sendNow} onChange={() => setSendNow(false)} />{text('定期发送', 'Schedule')}</label></div>
          {!sendNow && <div className="manager-schedule-fields"><label>{text('重复频率', 'Repeat')}<select value={scheduleType} onChange={(event) => setScheduleType(event.target.value)}><option value="once">{text('仅一次', 'One time')}</option><option value="daily">{text('每天', 'Daily')}</option><option value="weekly">{text('每周', 'Weekly')}</option><option value="monthly">{text('每月', 'Monthly')}</option></select></label><label>{text('首次发送时间', 'First send time')}<input type="datetime-local" required value={scheduledAt} onChange={(event) => setScheduledAt(event.target.value)} /></label><label>{text('时区', 'Time zone')}<select value={timeZone} onChange={(event) => setTimeZone(event.target.value)}>{timeZoneOptions.map((zone) => <option key={zone} value={zone}>{zone}</option>)}</select></label>{scheduleType === 'monthly' && <label>{text('每月发送日期', 'Monthly date')}<select value={monthlyRule} onChange={(event) => setMonthlyRule(event.target.value)}><option value="date">{text('按首次发送日期（短月按月末）', 'Same day as first send (clamp to month end)')}</option><option value="last-day">{text('每月最后一天', 'Last day of each month')}</option></select></label>}</div>}
          <p className="manager-email-retry-hint">{text('失败时最多自动重试 3 次。重复任务按选定时区执行；夏令时跳过的时间顺延，重复时间只发送一次。', 'Failed sends retry up to three times. Recurring tasks follow the selected time zone; skipped DST times move forward, and repeated times send once.')}</p>
          <div className="manager-email-form-actions"><button type="button" className="manager-outline-button" disabled={busy} onClick={saveDraft}>{busy ? '…' : text('保存草稿', 'Save draft')}</button><button className="manager-primary" disabled={!configured || busy || !recipient}>{text('预览并确认', 'Preview and confirm')}</button></div>
        </form>}
        {activePanel === 'drafts' && <div className="manager-email-list-view"><div className="manager-email-section-heading"><div><h3>{text('草稿', 'Drafts')}</h3><p>{text('保存在服务器，之后可继续编辑。', 'Saved on the server for later editing.')}</p></div><button className="manager-primary" onClick={() => { setActivePanel('compose'); setEditingDraftId(''); setRecipient(null); setSubject(''); setBodyHtml(''); }}>{text('新建邮件', 'New email')}</button></div>
          {loading ? <p className="manager-table-empty">{text('正在加载…', 'Loading…')}</p> : drafts.length === 0 ? <p className="manager-table-empty">{text('暂无草稿。', 'No drafts yet.')}</p> : <div className="manager-email-task-list">{drafts.map((draft) => <article className="manager-email-task" key={draft.id}><div className="manager-email-task-top"><div><strong>{draft.subject || text('未命名草稿', 'Untitled draft')}</strong><span>{draft.username ? `${draft.username} · ${draft.maskedEmail}` : text('尚未选择收件用户', 'No recipient selected')}</span></div></div><div className="manager-email-task-bottom"><span>{new Date(draft.updatedAt).toLocaleString(isChinese() ? 'zh-CN' : 'en-US')}</span><div><button type="button" className="manager-outline-button" disabled={busy} onClick={() => openDraft(draft)}>{text('编辑', 'Edit')}</button><button type="button" className="manager-email-cancel" disabled={busy} onClick={() => deleteDraft(draft)}>{text('删除', 'Delete')}</button></div></div></article>)}</div>}
        </div>}
        {activePanel === 'tasks' && <div className="manager-email-list-view"><div className="manager-email-section-heading"><div><h3>{text('已排期任务', 'Scheduled tasks')}</h3><p>{text('最近 100 项', 'Latest 100')}</p></div></div>
          {loading ? <p className="manager-table-empty">{text('正在加载…', 'Loading…')}</p> : tasks.length === 0 ? <p className="manager-table-empty">{text('暂无邮件任务。', 'No email tasks yet.')}</p> : <div className="manager-email-task-list">{tasks.map((task) => <article className="manager-email-task" key={task.id}>
            <div className="manager-email-task-top"><div><strong>{task.subject}</strong><span>{task.maskedEmail || '—'} · {scheduleLabel(task.scheduleType)} · {task.timeZone || 'UTC'}</span></div><span className={`manager-email-state ${task.status}`}>{stateLabel(task.status)}</span></div>
            <p className="manager-email-preview-text">{task.bodyPreview}</p>
            <div className="manager-email-task-bottom"><span>{task.status === 'completed' || task.status === 'failed' || task.status === 'cancelled' ? stateLabel(task.lastDeliveryStatus) : task.nextRunAt ? new Date(task.nextRunAt).toLocaleString(isChinese() ? 'zh-CN' : 'en-US', { timeZone: task.timeZone || 'UTC', timeZoneName: 'short' }) : '—'}{task.lastErrorCode ? ` · ${task.lastErrorCode}` : ''}</span><div>{task.status === 'scheduled' && <button className="manager-outline-button" disabled={busy} onClick={() => changeTaskStatus(task, 'paused')}>{text('暂停', 'Pause')}</button>}{task.status === 'paused' && <button className="manager-outline-button" disabled={busy} onClick={() => changeTaskStatus(task, 'scheduled')}>{text('恢复', 'Resume')}</button>}{task.status === 'failed' && <button className="manager-outline-button" disabled={busy} onClick={() => changeTaskStatus(task, 'scheduled')}>{text('重试', 'Retry')}</button>}{['scheduled', 'paused'].includes(task.status) && <button className="manager-email-cancel" disabled={busy} onClick={() => changeTaskStatus(task, 'cancelled')}>{text('取消', 'Cancel')}</button>}</div></div>
          </article>)}</div>}
        </div>}
      </div>
    </section>
    <article className="manager-delivery-card"><div className="manager-email-section-heading"><div><h3>{text('最近投递记录', 'Recent deliveries')}</h3><p>{text('显示状态与脱敏收件地址，不展示完整邮箱。', 'Statuses and masked addresses only; full email addresses are not shown.')}</p></div></div>
      <div className="manager-table-wrap"><table className="manager-users-table manager-delivery-table"><thead><tr><th>{text('主题', 'Subject')}</th><th>{text('收件人', 'Recipient')}</th><th>{text('状态', 'Status')}</th><th>{text('尝试次数', 'Attempts')}</th><th>{text('时间', 'Time')}</th></tr></thead><tbody>
        {deliveries.map((delivery) => <tr key={delivery.id}><td>{delivery.subject || '—'}{delivery.errorCode && <small className="manager-unverified">{delivery.errorCode}</small>}</td><td>{delivery.maskedEmail || '—'}</td><td><span className={`manager-email-state ${delivery.status}`}>{stateLabel(delivery.status)}</span>{delivery.lastEventType && <small>{delivery.lastEventType}</small>}</td><td>{delivery.attempts}</td><td>{new Date(delivery.lastEventAt || delivery.sentAt || delivery.createdAt).toLocaleString(isChinese() ? 'zh-CN' : 'en-US')}</td></tr>)}
        {!loading && deliveries.length === 0 && <tr><td className="manager-empty" colSpan="5">{text('还没有投递记录。', 'No deliveries yet.')}</td></tr>}
      </tbody></table></div>
    </article>
    {preview && <div className="manager-modal-backdrop" role="presentation"><section className="manager-email-modal" role="dialog" aria-modal="true" aria-labelledby="manager-email-preview-title"><header><div><p className="manager-eyebrow">{text('发送前确认', 'REVIEW BEFORE QUEUING')}</p><h2 id="manager-email-preview-title">{preview.subject}</h2></div><button className="manager-modal-close" onClick={() => setPreview(null)} aria-label={text('关闭', 'Close')}>×</button></header><div className="manager-email-modal-meta"><span>{text('收件人', 'To')}</span><strong>{preview.recipient.username} · {preview.recipient.maskedEmail}</strong><span>{text('发送方式', 'Delivery')}</span><strong>{preview.sendNow ? text('立即发送', 'Send now') : `${scheduleLabel(preview.scheduleType)} · ${preview.scheduledLocalAt.replace('T', ' ')} (${preview.timeZone})`}</strong></div><iframe title={text('邮件预览', 'Email preview')} sandbox="" srcDoc={`<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'"><style>body{font:16px Arial,sans-serif;color:#263b2e;line-height:1.6;padding:8px;overflow-wrap:anywhere}</style>${preview.bodyHtml}`} /><footer><button className="manager-outline-button" disabled={busy} onClick={() => setPreview(null)}>{text('返回编辑', 'Back to edit')}</button><button className="manager-primary" disabled={busy} onClick={confirmQueue}>{busy ? text('正在加入队列…', 'Queueing…') : text('确认并加入队列', 'Confirm and queue')}</button></footer></section></div>}
  </section>;
}
