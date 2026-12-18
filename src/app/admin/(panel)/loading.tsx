// Shown at once when someone opens a page, while the server fetches its data.
// It also lets links prefetch the page shell, so a tap gives instant feedback.
export default function Loading() {
  return (
    <div className="loading" aria-busy="true" aria-label="Loading">
      <div className="sk h" />
      <div className="kpis">{[0, 1, 2, 3].map((i) => <div key={i} className="sk k" />)}</div>
      <div className="sk p" />
    </div>
  );
}
