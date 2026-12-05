import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate, useParams } from 'react-router-dom';
import ContributionHeatmap from './ContributionHeatmap';
import ReportSections from './ReportSections';
import {
  getStudentFirstReportDate,
  getStudentReportRange,
  getStudentTheme,
  getStudentThemeById,
  getSession,
  updateStudentTheme,
} from '../services/api';

const isoDate = (date) => date.toISOString().slice(0, 10);
// 与详情页热力图窗口一致：上月 1 日 → 今日
const firstOfPrevMonth = () => {
  const now = new Date();
  const year = now.getMonth() === 0 ? now.getFullYear() - 1 : now.getFullYear();
  const month = now.getMonth() === 0 ? 12 : now.getMonth();
  return `${year}-${String(month).padStart(2, '0')}-01`;
};

const labels = {
  satisfied: '满意',
  average: '一般',
  dissatisfied: '不满意',
  other: '其他',
};

const PAGE_SIZE = 100;
// 服务端单次查询上限（见 routes/reports.ts）
const MAX_RANGE_DAYS = 731;

const shiftIsoDate = (iso, days) => {
  const date = new Date(`${iso}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
};

function PersonTimeline() {
  const { studentId } = useParams();
  const navigate = useNavigate();
  const [startDate, setStartDate] = useState(firstOfPrevMonth());
  const [endDate, setEndDate] = useState(isoDate(new Date()));
  const [sortDesc, setSortDesc] = useState(true);
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [firstDate, setFirstDate] = useState(null);
  const [showAllLoading, setShowAllLoading] = useState(false);
  const [showAllNotice, setShowAllNotice] = useState('');
  const [showTopButton, setShowTopButton] = useState(false);
  const [ownStudentId, setOwnStudentId] = useState(null);
  const [themeHtml, setThemeHtml] = useState(null);
  const [cardAlpha, setCardAlpha] = useState(94);           // 已保存的透明度（%）
  const [draftCardAlpha, setDraftCardAlpha] = useState(94); // 弹窗内实时预览值
  const [themeEditorOpen, setThemeEditorOpen] = useState(false);
  const [themeInput, setThemeInput] = useState('');
  const [themePreview, setThemePreview] = useState(null);
  const [themeBusy, setThemeBusy] = useState(false);
  const [themeMessage, setThemeMessage] = useState('');
  const themeFrameRef = useRef(null);

  // 预取该学生最早提交日期（只读接口，失败不阻塞页面）
  useEffect(() => {
    let active = true;
    setFirstDate(null);
    setShowAllNotice('');
    getStudentFirstReportDate(studentId)
      .then((response) => {
        if (active) setFirstDate(response.data.data.first_report_date);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [studentId]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    const params = {
      start_date: startDate,
      end_date: endDate,
      sort: sortDesc ? 'date_desc' : 'date_asc',
      page_size: PAGE_SIZE,
    };
    (async () => {
      try {
        const firstPage = await getStudentReportRange(studentId, {
          ...params,
          page: 1,
        });
        if (!active) return;
        const payload = firstPage.data.data;
        const pagination = firstPage.data.meta?.pagination;
        const total = pagination?.total ?? payload.reports.length;
        const totalPages = pagination?.total_pages
          ?? Math.ceil(total / PAGE_SIZE);
        let reports = payload.reports;
        for (let page = 2; page <= totalPages; page += 1) {
          const nextPage = await getStudentReportRange(studentId, {
            ...params,
            page,
          });
          if (!active) return;
          reports = reports.concat(nextPage.data.data.reports);
        }
        setData({ ...payload, reports });
      } catch (err) {
        if (!active) return;
        if (err.response?.status === 401) navigate('/', { replace: true });
        else setError(err.response?.data?.error?.message || '历史日报加载失败');
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [studentId, startDate, endDate, sortDesc, navigate]);

  // 当前登录学生（用于判断是否是"自己的展示页"）
  useEffect(() => {
    let active = true;
    getSession()
      .then(({ data }) => {
        if (active) setOwnStudentId(data.data.student.id || null);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [navigate]);

  // 详情数据到达后并行拉两路轻量数据（失败均静默保持默认）：
  // ① 背景取页面主人的定制（展示属性，所有人可见）；
  // ② 卡片透明度取查看者本人的阅读偏好（null 兜底 94），对自己浏览的每个展示页生效。
  useEffect(() => {
    if (!data) return;
    let active = true;
    getStudentThemeById(studentId)
      .then(({ data: theme }) => {
        if (!active) return;
        setThemeHtml(theme.data.html || null);
      })
      .catch(() => {});
    getStudentTheme()
      .then(({ data: mine }) => {
        if (!active) return;
        setCardAlpha(typeof mine.data.card_opacity === 'number' ? mine.data.card_opacity : 94);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [data, studentId]);

  const isOwnPage = Boolean(ownStudentId && ownStudentId === studentId);

  const openThemeEditor = () => {
    setThemeInput(themeHtml || '');
    setThemePreview(themeHtml || null);
    setDraftCardAlpha(cardAlpha);
    setThemeMessage('');
    setThemeEditorOpen(true);
  };

  const handleSaveTheme = async () => {
    if (themeBusy) return;
    const html = themeInput.trim();
    if (html && html.length > 100_000) {
      setThemeMessage('背景内容不能超过 100KB');
      return;
    }
    setThemeBusy(true);
    setThemeMessage('');
    try {
      const { data } = await updateStudentTheme(
        html ? themeInput : null,
        draftCardAlpha === 94 ? null : draftCardAlpha,
      );
      setThemeHtml(data.data.html || null);
      setCardAlpha(typeof data.data.card_opacity === 'number' ? data.data.card_opacity : 94);
      setThemeMessage((html || data.data.card_opacity !== null) ? '已保存' : '已恢复默认背景');
    } catch (err) {
      setThemeMessage(err.response?.data?.error?.message || '背景保存失败');
    } finally {
      setThemeBusy(false);
    }
  };

  const handleClearTheme = async () => {
    setThemeInput('');
    setThemePreview(null);
    setDraftCardAlpha(94);
    await handleSaveTheme();
  };

  // 滚动超过一屏后显示"回到顶部"
  useEffect(() => {
    const onScroll = () => setShowTopButton(window.scrollY > 400);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  // 指针坐标转发：沙箱脚本拿不到父页面鼠标事件，监听 message 协议即可做交互背景。
  // 协议：{ type:'theme-pointer', x, y } 即时转发移动；鼠标停住时以 100ms 心跳重发同一
  // 坐标，让 HTML 里的"250ms 无消息清线"不误伤静止场景；inside:false 表示鼠标已离开。
  useEffect(() => {
    if (!themeHtml) return undefined;
    let lastX = -1;
    let lastY = -1;
    let sendPointer = (x, y, inside) => {
      const frame = themeFrameRef.current;
      if (!frame?.contentWindow) return;
      frame.contentWindow.postMessage(
        { type: 'theme-pointer', x, y, ...(inside === false ? { inside: false } : {}) },
        '*',
      );
    };
    const forwardPointer = (event) => {
      lastX = event.clientX;
      lastY = event.clientY;
      sendPointer(lastX, lastY);
    };
    // 心跳：仅当鼠标已在页面上出现过（lastX >= 0）、移动事件停止时保持坐标流
    const heartbeat = setInterval(() => {
      if (lastX >= 0) sendPointer(lastX, lastY);
    }, 100);
    const onLeave = () => {
      if (lastX >= 0) {
        sendPointer(lastX, lastY, false);
        lastX = -1; // 心跳停摆，避免向沙箱持续重发过期坐标
      }
    };
    window.addEventListener('pointermove', forwardPointer, { passive: true });
    window.addEventListener('pointerleave', onLeave);
    window.addEventListener('blur', onLeave);
    document.addEventListener('mouseleave', onLeave);
    return () => {
      clearInterval(heartbeat);
      window.removeEventListener('pointermove', forwardPointer);
      window.removeEventListener('pointerleave', onLeave);
      window.removeEventListener('blur', onLeave);
      document.removeEventListener('mouseleave', onLeave);
    };
  }, [themeHtml]);

  const scrollToTop = () => {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleShowAll = () => {
    if (!firstDate) return;
    setShowAllLoading(true);
    setShowAllNotice('');
    const today = isoDate(new Date());
    let start = firstDate;
    if (shiftIsoDate(start, MAX_RANGE_DAYS) < today) {
      start = shiftIsoDate(today, -(MAX_RANGE_DAYS - 1));
      setShowAllNotice(`历史较长，已展示最近 ${MAX_RANGE_DAYS} 天（${start} 起）`);
    }
    setStartDate(start);
    setEndDate(today);
    setShowAllLoading(false);
  };

  const summary = useMemo(() => data?.summary || {}, [data]);

  return (
    <main
      className="container timeline-page"
      style={{ '--personal-card-alpha': (themeEditorOpen ? draftCardAlpha : cardAlpha) / 100 }}
    >
      <button className="btn btn--ghost mb-3" onClick={() => navigate('/dashboard')}>
        返回看板
      </button>
      <section className="section">
        <div className="timeline-header">
          <div>
            <h1 className="heading">{data?.student?.name || '工作详情'}</h1>
          </div>
          <div className="timeline-filters">
            {isOwnPage && (
              <button
                type="button"
                className="btn btn--ghost"
                onClick={openThemeEditor}
                title="为自己的个人展示页设置自定义背景（仅影响此页）"
              >
                自定义背景
              </button>
            )}
            <label>
              开始日期
              <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
            </label>
            <label>
              结束日期
              <input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} />
            </label>
            <button
              type="button"
              className="btn btn--ghost timeline-sort-btn"
              onClick={() => setSortDesc((current) => !current)}
              title="切换日报排序"
            >
              日期 {sortDesc ? '↓ 降序' : '↑ 升序'}
            </button>
            <button
              type="button"
              className="btn btn--ghost"
              onClick={handleShowAll}
              disabled={!firstDate || showAllLoading || loading}
              title={firstDate
                ? `展示从首次提交（${firstDate}）到今天`
                : '该学生暂无提交记录'}
            >
              展示全部
            </button>
          </div>
        </div>
        {showAllNotice && (
          <p className="text-muted timeline-notice" role="status">{showAllNotice}</p>
        )}
        {data && (
          <div className="timeline-summary">
            <span>共提交 {summary.submitted || 0} 天</span>
            <span>满意 {summary.satisfied || 0}</span>
            <span>一般 {summary.average || 0}</span>
            <span>不满意 {summary.dissatisfied || 0}</span>
            <span>其他 {summary.other || 0}</span>
          </div>
        )}
      </section>

      {data && <ContributionHeatmap reports={data.reports} />}

      {error && <p className="text-danger">{error}</p>}
      {loading ? <p className="text-muted">正在加载...</p> : (
        <div className="timeline-list">
          {(data?.reports || []).map((report) => (
            <article key={report.id || report.report_date} className="card timeline-entry">
              <header>
                <time>{report.report_date}</time>
                <span className={`status-chip evaluation-${report.self_evaluation}`}>
                  {labels[report.self_evaluation]}
                </span>
              </header>
              <ReportSections report={report} />
            </article>
          ))}
          {!loading && !data?.reports?.length && <p className="text-muted">该时间段暂无日报。</p>}
        </div>
      )}

      {showTopButton && (
        <button
          type="button"
          className="back-to-top"
          onClick={scrollToTop}
          aria-label="回到顶部"
          title="回到顶部"
        >
          ↑
        </button>
      )}

      {themeHtml && (
        <iframe
          ref={themeFrameRef}
          className="personal-theme-bg"
          sandbox="allow-scripts"
          srcDoc={themeHtml}
          title="个人展示页背景"
        />
      )}

      {themeEditorOpen && createPortal(
        <div className="modalOverlay" onClick={() => setThemeEditorOpen(false)}>
          <div
            className="modalContent reminder-preview-modal theme-editor-modal"
            onClick={(event) => event.stopPropagation()}
          >
            <button
              className="modalClose"
              onClick={() => setThemeEditorOpen(false)}
              aria-label="关闭"
            >×</button>
            <h3>自定义背景（完整 HTML · 支持脚本动画）</h3>
            <label className="theme-opacity-row">
              <span>卡片白底不透明度（<strong>{draftCardAlpha}%</strong>，页面即时预览）——这是<strong>你个人的阅读偏好</strong>：你查看任何人的展示页（包括其他同学）时都用这个值；别人看你的页面时用的是他们自己的设置</span>
              <input
                type="range"
                min="30"
                max="100"
                step="1"
                value={draftCardAlpha}
                onChange={(event) => setDraftCardAlpha(Number(event.target.value))}
              />
            </label>
            <details className="theme-hint text-muted">
              <summary>使用说明与鼠标交互协议（点开查看）</summary>
              <ul>
                <li>粘贴<strong>完整 HTML 文档</strong>，不超过 100KB；保存前建议先点「预览」。</li>
                <li>脚本<strong>可以运行</strong>（动画/交互都行），但处于沙箱：拿不到任何 Cookie、
                  页面内容、localStorage，也无法影响本站其它功能；<strong
                    style={{ color: '#dc2626' }}
                  >内容由本人负责</strong>。</li>
                <li>背景层<strong>收不到任何鼠标事件</strong>（pointer-events:none），请勿依赖
                  mousemove / pointermove。</li>
                <li><strong>鼠标交互协议</strong>：父页面把鼠标坐标以 message 转发给背景（鼠标静止时仍会持续收到 100ms 心跳，只有鼠标离开页面才停）；<code>x/y</code> 为页面视口坐标（与背景 1:1 对齐），<code>inside:false</code> 表示鼠标已离开页面、应清除连线。</li>
              </ul>
              <pre className="theme-hint-code">{`window.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'theme-pointer') {
    if (event.data.inside === false) {
      pointer = null;            // 鼠标离开页面，清除连线
      return;
    }
    pointer = { x: event.data.x, y: event.data.y };
    // 鼠标静止时父页面会持续心跳，无需自判超时；
    // 若想兼容无心跳场景，可保留 250ms 无消息清除连线。
  }
});`}</pre>
              <ul>
                <li>背景仅作用于<strong>自己的个人展示页</strong>，他人浏览你的页面会看到同款背景。</li>
                <li>卡片不透明度是<strong>查看者本人的设置</strong>：改它影响的是你看到的每一张展示页卡片，不影响别人。</li>
                <li>「恢复默认」会清空自定义内容，回到系统默认背景。</li>
              </ul>
            </details>
            <textarea
              className="input theme-editor-textarea"
              rows={10}
              value={themeInput}
              onChange={(event) => setThemeInput(event.target.value)}
              placeholder={'<!DOCTYPE html>\n<html><body style="background:#f0f9ff">\n  <div style="text-align:center;color:#93c5fd;font-size:32px;">…</div>\n</body></html>'}
            />
            <div className="theme-editor-actions">
              <button
                className="btn btn--ghost"
                onClick={() => setThemePreview(themeInput.trim() || null)}
                disabled={isBlank(themeInput)}
              >
                预览
              </button>
              <button
                className="btn btn--ghost"
                onClick={handleClearTheme}
                disabled={themeBusy}
              >
                恢复默认
              </button>
              <button
                className="btn btn--primary"
                onClick={handleSaveTheme}
                disabled={themeBusy}
              >
                保存
              </button>
            </div>
            {themeMessage && <p className="text-muted">{themeMessage}</p>}
            {themePreview && (
              <iframe
                className="theme-preview-frame"
                sandbox="allow-scripts"
                srcDoc={themePreview}
                title="背景预览"
              />
            )}
          </div>
        </div>,
        document.body,
      )}
    </main>
  );
}

const isBlank = (value) => !(value || '').trim();

export default PersonTimeline;
