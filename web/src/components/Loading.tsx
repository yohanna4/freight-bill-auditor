/** Grey shapes where the content will be, so the page does not jump. */
export const Loading = () => (
  <div className="bones" role="status">
    <span className="hidden">Loading…</span>
    <i style={{ width: '55%', height: 32 }} />
    <div className="card">{[80, 65, 72].map((width) => <i key={width} style={{ width: `${width}%`, height: 20 }} />)}</div>
  </div>
);
