"use client";

export function PrintButton() {
  return (
    <button
      type="button"
      className="button"
      data-testid="print"
      onClick={() => {
        window.print();
      }}
    >
      Print or save as PDF
    </button>
  );
}
