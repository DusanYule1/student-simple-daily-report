import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import ReportSections from './ReportSections';
import { buildSearchIndex, filterStudents } from '../services/pinyinSearch';
import {
  getMonthlyBoard,
  getNotificationPrefs,
  getProgressByDate,
  getSession,
  getTodayReport,
  logout,
  submitProgress,
  updateNotificationPrefs,
} from '../services/api';
import MonthActivityCalendar from './MonthActivityCalendar';

const evaluationOptions = [
  { value: 'satisfied', label: '满意' },
  { value: 'average', label: '一般' },
  { value: 'dissatisfied', label: '不满意' },
  { value: 'other', label: '其他' },
];

const currentMonth = () =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
  }).format(new Date()).slice(0, 7);

const shiftMonth = (month, offset) => {
  const [year, value] = month.split('-').map(Number);
  const date = new Date(Date.UTC(year, value - 1 + offset, 1));
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
};

const emptyForm = {
  self_evaluation: 'satisfied',
  today_summary: '',
  tomorrow_plan: '',
  other_notes: '',
};

const BOARD_CACHE_PREFIX = 'student-daily-report:board:';
const BOARD_CACHE_TTL_MS = 60_000;

// 缓存按月份一份：搜索完全在前端做（含拼音），不再按关键词分缓存。
const boardCacheKey = (month) => `${BOARD_CACHE_PREFIX}${month}:all`;

const readBoardCache = (month) => {
  try {
    const raw = sessionStorage.getItem(boardCacheKey(month));
    if (!raw) return null;
    const cached = JSON.parse(raw);
    if (Date.now() - cached.savedAt > BOARD_CACHE_TTL_MS) {
      sessionStorage.removeItem(boardCacheKey(month));
      return null;
    }
    return cached.students;
  } catch {
    return null;
  }
};

const writeBoardCache = (month, students) => {
  try {
    sessionStorage.setItem(boardCacheKey(month), JSON.stringify({
      savedAt: Date.now(),
      students,
    }));
  } catch {
    // Storage may be unavailable in privacy modes; network loading still works.
  }
};

const clearBoardCache = () => {
  try {
    Object.keys(sessionStorage)
      .filter((key) => key.startsWith(BOARD_CACHE_PREFIX))
      .forEach((key) => sessionStorage.removeItem(key));
  } catch {
    // Ignore unavailable storage.
  }
};

function Dashboard() {
  const [session, setSession] = useState(null);
  const [month, setMonth] = useState(currentMonth);
  const [board, setBoard] = useState([]);
  const [query, setQuery] = useState('');
  const [activeTab, setActiveTab] = useState('board');
  const [form, setForm] = useState(emptyForm);
  const [detail, setDetail] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [saveSuccess, setSaveSuccess] = useState(false);
  const [message, setMessage] = useState('');
  const [reminderOn, setReminderOn] = useState(null);
  const [reminderEmail, setReminderEmail] = useState(true);
  const [reminderBusy, setReminderBusy] = useState(false);
  const boardRequestId = useRef(0);
  const boardRef = useRef(null);
  const [boardScrollable, setBoardScrollable] = useState(false);
  const navigate = useNavigate();

  useEffect(() => {
    getSession()
      .then(({ data }) => {
        const value = data.data;
        if (value.student.must_change_password) {
          navigate('/change-password', { replace: true });
          return;
        }
        setSession(value);
      })
      .catch(() => navigate('/', { replace: true }));
  }, [navigate]);

  // 填写提醒订阅状态（页面进来自取一次，接口失败不打扰主流程）
  useEffect(() => {
    if (!session) return;
    let active = true;
    getNotificationPrefs()
      .then(({ data }) => {
        if (!active) return;
        setReminderOn(Boolean(data.data.fill_reminder_enabled));
        setReminderEmail(Boolean(data.data.email));
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [session]);

  const handleToggleReminder = async () => {
    if (reminderBusy) return;
    if (!reminderEmail) {
      setMessage('尚未配置邮箱，请联系管理员在后台设置邮箱后再订阅提醒');
      return;
    }
    setReminderBusy(true);
    setMessage('');
    try {
      const next = !reminderOn;
      const { data } = await updateNotificationPrefs(next);
      setReminderOn(Boolean(data.data.fill_reminder_enabled));
      setMessage(next
        ? '已订阅：每晚 23:00 检查，未填写日报时会发邮件提醒'
        : '已取消订阅填写提醒');
    } catch (error) {
      setMessage(error.response?.data?.error?.message || '提醒订阅操作失败');
    } finally {
      setReminderBusy(false);
    }
  };

  // 搜索（汉字/全拼/首字母缩写）在前端即时完成，无需防抖。
  const visibleBoard = useMemo(() => {
    const indexed = buildSearchIndex(board);
    return filterStudents(indexed, query);
  }, [board, query]);

  // 看板内容宽于容器时右缘做渐隐，提示"可横向滚动"（手机上 31 天格子必然溢出）
  useEffect(() => {
    const el = boardRef.current;
    if (!el) return undefined;
    const check = () => setBoardScrollable(el.scrollWidth > el.clientWidth + 1);
    check();
    window.addEventListener('resize', check);
    return () => window.removeEventListener('resize', check);
  }, [loading, board, query]);

  const loadBoard = useCallback(async ({ force = false } = {}) => {
    const requestId = ++boardRequestId.current;
    const cached = force ? null : readBoardCache(month);
    if (cached) {
      setBoard(cached);
      setLoading(false);
    } else {
      setLoading(true);
    }
    try {
      // 始终拉全量看板，搜索（含拼音）在前端过滤。
      const { data } = await getMonthlyBoard(month);
      if (requestId !== boardRequestId.current) return;
      setBoard(data.data.students);
      writeBoardCache(month, data.data.students);
    } catch (error) {
      if (requestId !== boardRequestId.current) return;
      if (error.response?.status === 401) {
        navigate('/', { replace: true });
      } else {
        setMessage(error.response?.data?.error?.message || '看板加载失败');
      }
    } finally {
      if (requestId === boardRequestId.current) setLoading(false);
    }
  }, [month, navigate]);

  useEffect(() => {
    if (session) loadBoard();
  }, [session, loadBoard]);

  useEffect(() => {
    if (!session || activeTab !== 'form') return;
    getTodayReport()
      .then(({ data }) => {
        const payload = data.data;
        const source = payload.report || payload.prefill || emptyForm;
        setForm({
          self_evaluation: source.self_evaluation || 'satisfied',
          today_summary: source.today_summary || '',
          tomorrow_plan: source.tomorrow_plan || '',
          other_notes: source.other_notes || '',
        });
      })
      .catch(() => setMessage('今日日报加载失败'));
  }, [session, activeTab]);

  const monthLabel = useMemo(() => {
    const [year, value] = month.split('-');
    return `${year} 年 ${Number(value)} 月`;
  }, [month]);

  const monthDays = useMemo(() => {
    const [year, value] = month.split('-').map(Number);
    const count = new Date(Date.UTC(year, value, 0)).getUTCDate();
    return Array.from({ length: count }, (_, index) => index + 1);
  }, [month]);

  const handleDayClick = async (student, activity) => {
    if (activity.openTimeline) {
      navigate(`/people/${student.id}/reports`);
      return;
    }
    setDetail(null);
    setDetailLoading(true);
    setMessage('');
    try {
      const { data } = await getProgressByDate(student.id, activity.date);
      setDetail(data.data);
    } catch {
      setMessage('日报详情加载失败');
    } finally {
      setDetailLoading(false);
    }
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    setSubmitting(true);
    setMessage('');
    try {
      await submitProgress(form);
      setSaveSuccess(true);
      clearBoardCache();
      await Promise.all([
        loadBoard({ force: true }),
        new Promise((resolve) => setTimeout(resolve, 1000)),
      ]);
      setActiveTab('board');
      setSaveSuccess(false);
    } catch (error) {
      setMessage(error.response?.data?.error?.message || '日报提交失败');
      setSaveSuccess(false);
    } finally {
      setSubmitting(false);
    }
  };

  const handleLogout = async () => {
    await logout();
    navigate('/', { replace: true });
  };

  return (
    <main className="container container--fluid">
      <header className="navbar">
        <div>
          <h1 className="navbar-title">学生日报</h1>
          {session && <span className="subtle">你好，{session.student.name}</span>}
        </div>
        <div className="navbar-actions">
          <button
            type="button"
            className={`btn btn--ghost bell-btn ${reminderOn ? 'bell-btn--on' : ''}`}
            onClick={handleToggleReminder}
            disabled={reminderBusy}
            aria-pressed={reminderOn === true}
            title={reminderOn
              ? '已订阅：每晚 23:00 提醒填写日报（点击取消）'
              : '订阅填写提醒：每晚 23:00 检查，未填写日报时邮件提醒'}
          >
            {reminderOn ? '🔔' : '🔕'}<span className="bell-btn__text">填写提醒</span>
          </button>
          <button className="btn btn--ghost" onClick={() => navigate('/change-password')}>
            修改密码
          </button>
          <button className="btn btn--ghost" onClick={handleLogout}>退出</button>
        </div>
      </header>

      <div className="tabs mb-4">
        <button
          className={`tab ${activeTab === 'board' ? 'is-active' : ''}`}
          onClick={() => setActiveTab('board')}
        >
          月度看板
        </button>
        <button
          className={`tab ${activeTab === 'form' ? 'is-active' : ''}`}
          onClick={() => setActiveTab('form')}
        >
          填写今日日报
        </button>
      </div>

      {message && <div className="notice mb-3">{message}</div>}

      {activeTab === 'board' && (
        <section>
          <div className="board-toolbar">
            <div className="month-nav">
              <button className="btn btn--ghost" onClick={() => setMonth(shiftMonth(month, -1))}>
                上个月
              </button>
              <strong>{monthLabel}</strong>
              <button className="btn btn--ghost" onClick={() => setMonth(shiftMonth(month, 1))}>
                下个月
              </button>
              <button className="btn btn--ghost" onClick={() => setMonth(currentMonth())}>
                回到本月
              </button>
            </div>
            <input
              className="input board-search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="搜索学生姓名 / 拼音 / 缩写"
            />
          </div>

          <div className="evaluation-legend">
            {evaluationOptions.map((option) => (
              <span key={option.value}>
                <i className={`legend-dot evaluation-${option.value}`} />
                {option.label}
              </span>
            ))}
            <span><i className="legend-dot evaluation-missing" />未提交</span>
          </div>

          {loading ? (
            <p className="text-muted">正在加载看板...</p>
          ) : (
            <div className={`board-frame${boardScrollable ? ' is-pannable' : ''}`}>
              <div className="activity-board-scroll" ref={boardRef}>
                <div className="activity-card-list">
                  {!!visibleBoard.length && (
                    <div
                      className="activity-table-header"
                      style={{ '--activity-days': monthDays.length }}
                      aria-hidden="true"
                    >
                      <span className="activity-table-header__name">学生</span>
                      <div className="activity-table-header__days">
                        {monthDays.map((day) => (
                          <span key={day}>{day % 5 === 1 ? day : ''}</span>
                        ))}
                      </div>
                    </div>
                  )}
                  {visibleBoard.map((item) => (
                    <MonthActivityCalendar
                      key={item.student.id}
                      student={item.student}
                      activities={item.activities}
                      onDayClick={(activity) => handleDayClick(item.student, activity)}
                    />
                  ))}
                  {!visibleBoard.length && <p className="text-muted">没有匹配的学生。</p>}
                </div>
              </div>
            </div>
          )}
        </section>
      )}

      {activeTab === 'form' && (
        <section className="section narrow">
          <h2 className="heading">填写今日日报</h2>
          <form className="report-form" onSubmit={handleSubmit}>
            <fieldset className="evaluation-picker">
              <legend className="label">自我评价</legend>
              {evaluationOptions.map((option) => (
                <label key={option.value} className={`evaluation-option evaluation-${option.value}`}>
                  <input
                    type="radio"
                    name="self_evaluation"
                    checked={form.self_evaluation === option.value}
                    onChange={() => setForm({ ...form, self_evaluation: option.value })}
                  />
                  {option.label}
                </label>
              ))}
            </fieldset>
            <label className="label">
              今日总结
              <textarea
                className="input"
                rows="7"
                value={form.today_summary}
                onChange={(event) => setForm({ ...form, today_summary: event.target.value })}
              />
            </label>
            <label className="label">
              明日计划
              <textarea
                className="input"
                rows="7"
                value={form.tomorrow_plan}
                onChange={(event) => setForm({ ...form, tomorrow_plan: event.target.value })}
              />
            </label>
            <label className="label">
              其他说明
              <textarea
                className="input"
                rows="7"
                value={form.other_notes}
                onChange={(event) => setForm({ ...form, other_notes: event.target.value })}
                placeholder="遇到的困难、需要的支持或其他备注"
              />
            </label>
            <button className="btn btn--primary" type="submit" disabled={submitting}>
              {submitting ? '正在保存…' : '保存日报'}
            </button>
          </form>
        </section>
      )}

      {/* 弹窗用 Portal 挂到 body：fixed 定位以视口为基准，不受任何祖先容器影响 */}
      {saveSuccess && createPortal(
        <div className="success-popup" role="status" aria-live="polite">
          <div className="success-popup__icon">✓</div>
          <strong>保存成功</strong>
          <span>即将返回月度看板…</span>
        </div>,
        document.body,
      )}

      {detailLoading && createPortal(
        <div className="modalOverlay" role="status" aria-live="polite">
          <div className="detail-loading">
            <span className="detail-loading__spinner" aria-hidden="true" />
            <strong>正在加载日报详情</strong>
            <span>请稍候…</span>
          </div>
        </div>,
        document.body,
      )}

      {detail && createPortal(
        <div className="modalOverlay" onClick={() => setDetail(null)}>
          <article className="modalContent report-detail" onClick={(event) => event.stopPropagation()}>
            <button className="modalClose" onClick={() => setDetail(null)} aria-label="关闭">×</button>
            <h2>{detail.student.name} · {detail.report_date}</h2>
            <p><strong>自我评价：</strong>{
              evaluationOptions.find((item) => item.value === detail.self_evaluation)?.label
            }</p>
            <ReportSections report={detail} />
          </article>
        </div>,
        document.body,
      )}
    </main>
  );
}

export default Dashboard;
