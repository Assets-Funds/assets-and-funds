"use client";

/** A link to an estimate row that opens it, brings it into view and focuses its summary. */
export function ReviewLink({
  rowKey,
  children,
}: {
  rowKey: string;
  children: React.ReactNode;
}): React.JSX.Element {
  const id = `row-${rowKey}`;
  const open = (event: React.MouseEvent): void => {
    const row = document.getElementById(id);
    const details = row?.querySelector("details");
    const summary = details?.querySelector("summary");
    if (!row || !details || !summary) return;
    // following the hash would move the focus off the row
    event.preventDefault();
    details.open = true;
    summary.focus({ preventScroll: true });
    row.scrollIntoView();
  };
  return (
    <a
      href={`#${id}`}
      onClick={open}
      className="text-link focus-ring break-words underline underline-offset-4"
    >
      {children}
    </a>
  );
}
