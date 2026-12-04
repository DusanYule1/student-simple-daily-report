import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import ContributionHeatmap from './ContributionHeatmap';
import ReportSections from './ReportSections';
import {
  getStudentFirstReportDate,
  getStudentReportRange,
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

  // 滚动超过一屏后显示"回到顶部"
  useEffect(() => {
    const onScroll = () => setShowTopButton(window.scrollY > 400);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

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
    <main className="container timeline-page">
      <button className="btn btn--ghost mb-3" onClick={() => navigate('/dashboard')}>
        返回看板
      </button>
      <section className="section">
        <div className="timeline-header">
          <div>
            <h1 className="heading">{data?.student?.name || '工作详情'}</h1>
          </div>
          <div className="timeline-filters">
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
    </main>
  );
}

export default PersonTimeline;
