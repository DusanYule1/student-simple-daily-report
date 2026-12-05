import React, { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import {
  createAdminStudent,
  getAdminMe,
  listAdminStudents,
  listAdminAuditLogs,
  listNotificationRuns,
  previewFillReminder,
  resetAdminStudentPassword,
  retryNotificationRun,
  sendFillReminder,
  updateAdminStudent,
} from '../services/api';
import { isAdminLocalMode, localAdminLogout, supabase } from '../services/supabaseLocal';

const messageOf = (error) =>
  error.response?.data?.error?.message || error.message || '操作失败';

export default function AdminDashboard() {
  const navigate = useNavigate();
  const [admin, setAdmin] = useState(null);
  const [students, setStudents] = useState([]);
  const [runs, setRuns] = useState([]);
  const [auditLogs, setAuditLogs] = useState([]);
  const [query, setQuery] = useState('');
  const [error, setError] = useState('');
  const [studentForm, setStudentForm] = useState({
    name: '', username: '', email: '', temporary_password: '', status: 'active',
  });
  const [reminderDate, setReminderDate] = useState(
    () => new Date().toISOString().slice(0, 10),
  );
  const [reminderStudentId, setReminderStudentId] = useState('');
  const [reminderPreview, setReminderPreview] = useState(null);
  const [reminderBusy, setReminderBusy] = useState(false);
  const [reminderMessage, setReminderMessage] = useState('');

  const load = useCallback(async () => {
    try {
      const [me, studentResult, runResult, auditResult] = await Promise.all([
        getAdminMe(),
        listAdminStudents({ q: query || undefined, page_size: 100 }),
        listNotificationRuns(),
        listAdminAuditLogs(),
      ]);
      setAdmin(me.data.data);
      setStudents(studentResult.data.data);
      setRuns(runResult.data.data);
      setAuditLogs(auditResult.data.data);
      setError('');
    } catch (requestError) {
      if (requestError.response?.status === 401 || requestError.response?.status === 403) {
        if (isAdminLocalMode) localAdminLogout();
        else await supabase?.auth.signOut();
        navigate('/admin/login', { replace: true });
        return;
      }
      setError(messageOf(requestError));
    }
  }, [navigate, query]);

  useEffect(() => { load(); }, [load]);

  const addStudent = async (event) => {
    event.preventDefault();
    try {
      const payload = { ...studentForm, email: studentForm.email.trim() || undefined };
      await createAdminStudent(payload);
      setStudentForm({ name: '', username: '', email: '', temporary_password: '', status: 'active' });
      await load();
    } catch (requestError) { setError(messageOf(requestError)); }
  };

  const toggleStudent = async (student) => {
    const status = student.status === 'active' ? 'disabled' : 'active';
    if (!window.confirm(`确认${status === 'active' ? '启用' : '停用'} ${student.name}？`)) return;
    try { await updateAdminStudent(student.id, { status }); await load(); }
    catch (requestError) { setError(messageOf(requestError)); }
  };

  const toggleExempt = async (student) => {
    const next = !student.missing_report_exempt;
    if (!window.confirm(`确认${next ? '暂停' : '恢复'}统计 ${student.name} 的未提交天数？`)) return;
    try {
      await updateAdminStudent(student.id, { missing_report_exempt: next });
      await load();
    } catch (requestError) { setError(messageOf(requestError)); }
  };

  const resetPassword = async (student) => {
    const value = window.prompt(`为 ${student.name} 设置临时密码（至少 8 位）`);
    if (!value) return;
    try {
      await resetAdminStudentPassword(student.id, value);
      window.alert('密码已重置，学生下次登录必须修改密码。');
      await load();
    } catch (requestError) { setError(messageOf(requestError)); }
  };

  const editStudent = async (student) => {
    const name = window.prompt('学生姓名', student.name);
    if (!name) return;
    const username = window.prompt('登录用户名', student.username);
    if (!username) return;
    const email = window.prompt('学生邮箱', student.email || '');
    if (!email) return;
    try { await updateAdminStudent(student.id, { name, username, email }); await load(); }
    catch (requestError) { setError(messageOf(requestError)); }
  };

  const retry = async () => {
    const date = window.prompt('补发日期（YYYY-MM-DD）');
    if (!date) return;
    const reason = window.prompt('补发原因');
    if (!reason) return;
    try { await retryNotificationRun(date, reason); await load(); }
    catch (requestError) { setError(messageOf(requestError)); }
  };

  // 填写提醒：定向预览/发送（与每晚 23:00 的自动提醒同一邮件内容）
  const handleReminderPreview = async () => {
    if (!reminderStudentId) {
      setReminderMessage('请先选择学生');
      return;
    }
    setReminderBusy(true);
    setReminderMessage('');
    try {
      const { data } = await previewFillReminder(reminderStudentId, reminderDate);
      setReminderPreview(data.data);
    } catch (requestError) {
      setReminderMessage(messageOf(requestError));
    } finally {
      setReminderBusy(false);
    }
  };

  const handleReminderSend = async () => {
    if (!reminderStudentId) {
      setReminderMessage('请先选择学生');
      return;
    }
    const student = students.find((item) => item.id === reminderStudentId);
    if (!window.confirm(
      `确定向 ${student?.name || '该学生'} 发送 ${reminderDate} 的填写提醒？`,
    )) return;
    setReminderBusy(true);
    setReminderMessage('');
    try {
      const { data } = await sendFillReminder(reminderStudentId, reminderDate);
      setReminderMessage(`已发送至 ${data.data.email}（${data.data.report_date}）`);
    } catch (requestError) {
      setReminderMessage(messageOf(requestError));
    } finally {
      setReminderBusy(false);
    }
  };

  return (
    <main className="admin-shell">
      <header className="admin-header">
        <div><h1>系统管理</h1><span className="muted">{admin?.name} · {admin?.email}</span></div>
        <button className="btn btn--ghost" onClick={async () => {
          if (isAdminLocalMode) localAdminLogout();
          else await supabase?.auth.signOut();
          navigate('/admin/login', { replace: true });
        }}>退出</button>
      </header>
      {error && <div className="alert alert--error">{error}</div>}

      <section className="panel admin-section">
        <div className="section-heading"><h2>学生用户</h2>
          <input placeholder="搜索姓名或用户名" value={query} onChange={(e) => setQuery(e.target.value)} />
        </div>
        <form className="inline-form" onSubmit={addStudent}>
          <input placeholder="姓名" value={studentForm.name} onChange={(e) => setStudentForm({ ...studentForm, name: e.target.value })} required />
          <input placeholder="用户名" value={studentForm.username} onChange={(e) => setStudentForm({ ...studentForm, username: e.target.value })} required />
          <input type="email" placeholder="学生邮箱（留空则不收日报）" value={studentForm.email} onChange={(e) => setStudentForm({ ...studentForm, email: e.target.value })} />
          <input type="password" placeholder="临时密码（至少 8 位）" value={studentForm.temporary_password} onChange={(e) => setStudentForm({ ...studentForm, temporary_password: e.target.value })} minLength="8" required />
          <button className="btn btn--primary">新增学生</button>
        </form>
        <div className="table-scroll"><table><thead><tr><th>姓名</th><th>用户名</th><th>邮箱</th><th>状态</th><th>改密</th><th>未提交统计</th><th>最后登录</th><th>操作</th></tr></thead>
          <tbody>{students.map((student) => <tr key={student.id}>
            <td>{student.name}</td><td>{student.username}</td><td>{student.email || <strong className="text-danger">待补充</strong>}</td>
            <td>{student.status === 'active' ? '启用' : '停用'}</td>
            <td>{student.must_change_password ? '待修改' : '正常'}</td>
            <td>{student.status === 'active' && (
              <button
                className={student.missing_report_exempt ? 'btn btn--danger' : 'btn btn--ghost'}
                onClick={() => toggleExempt(student)}
              >{student.missing_report_exempt ? '已暂停统计' : '正常统计'}</button>
            )}</td>
            <td>{student.last_login_at ? new Date(student.last_login_at).toLocaleString() : '—'}</td>
            <td className="actions"><button onClick={() => editStudent(student)}>编辑</button>
              <button onClick={() => resetPassword(student)}>重置密码</button>
              <button onClick={() => toggleStudent(student)}>{student.status === 'active' ? '停用' : '启用'}</button></td>
          </tr>)}</tbody></table></div>
      </section>

      <section className="panel admin-section">
        <div className="section-heading">
          <h2>填写提醒</h2>
          <span className="muted">每天 23:00 自动提醒"已订阅且未填写"的学生；此处可定向预览或发送同一封邮件</span>
        </div>
        <div className="inline-form">
          <label>
            日期
            <input
              type="date"
              value={reminderDate}
              onChange={(event) => setReminderDate(event.target.value)}
            />
          </label>
          <label>
            学生
            <select
              value={reminderStudentId}
              onChange={(event) => setReminderStudentId(event.target.value)}
            >
              <option value="">选择学生…</option>
              {students.map((student) => (
                <option key={student.id} value={student.id}>
                  {student.name}（{student.username}）
                </option>
              ))}
            </select>
          </label>
          <button className="btn btn--ghost" onClick={handleReminderPreview} disabled={reminderBusy}>
            预览邮件
          </button>
          <button className="btn btn--primary" onClick={handleReminderSend} disabled={reminderBusy}>
            发送提醒
          </button>
        </div>
        {reminderMessage && <p className="muted">{reminderMessage}</p>}
        <p className="muted">手动发送不受学生订阅开关限制；学生未配置邮箱时会提示。</p>
      </section>

      <section className="panel admin-section">
        <div className="section-heading"><h2>邮件发送记录</h2><button className="btn btn--ghost" onClick={retry}>手动补发</button></div>
        <div className="table-scroll"><table><thead><tr><th>日期</th><th>状态</th><th>次数</th><th>收件人</th><th>完成时间</th><th>错误</th></tr></thead>
          <tbody>{runs.map((run) => <tr key={run.id}><td>{run.report_date}</td><td>{run.status}</td>
            <td>{run.attempt_count}</td><td>{run.recipient_count}</td>
            <td>{run.finished_at ? new Date(run.finished_at).toLocaleString() : '—'}</td>
            <td>{run.error_summary || '—'}</td></tr>)}</tbody></table></div>
      </section>

      <section className="panel admin-section">
        <h2>管理员审计记录</h2>
        <div className="table-scroll"><table><thead><tr><th>时间</th><th>管理员</th><th>操作</th><th>目标学生</th><th>变更摘要</th></tr></thead>
          <tbody>{auditLogs.map((log) => <tr key={log.id}>
            <td>{new Date(log.created_at).toLocaleString()}</td>
            <td>{log.actor?.name || '—'}</td><td>{log.action}</td>
            <td>{log.target_student?.name || '—'}</td>
            <td><code>{JSON.stringify(log.change_summary)}</code></td>
          </tr>)}</tbody></table></div>
      </section>

      {reminderPreview && createPortal(
        <div className="modalOverlay" onClick={() => setReminderPreview(null)}>
          <div
            className="modalContent reminder-preview-modal"
            onClick={(event) => event.stopPropagation()}
          >
            <button
              className="modalClose"
              onClick={() => setReminderPreview(null)}
              aria-label="关闭"
            >×</button>
            <h3>{reminderPreview.subject}</h3>
            <iframe
              className="reminder-preview-frame"
              title="提醒邮件预览"
              srcDoc={reminderPreview.html}
            />
          </div>
        </div>,
        document.body,
      )}
    </main>
  );
}
