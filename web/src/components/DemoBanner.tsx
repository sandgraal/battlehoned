export function DemoBanner() {
  return (
    <div className="demo-banner" role="note" data-testid="demo-banner">
      <div className="wrap">
        <strong>Demo data.</strong> This site is not connected to a database yet, so every
        match, name and number here is made up for the preview.
      </div>
    </div>
  );
}
