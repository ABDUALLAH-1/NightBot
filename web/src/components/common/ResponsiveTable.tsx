import React from 'react';

export interface TableColumnDef<T> {
  key: string;
  header: string;
  render: (row: T) => React.ReactNode;
}

export function ResponsiveTable<T extends { id?: string; _id?: string }>({
  rows,
  columns,
  caption,
  emptyText = 'No items found.',
}: {
  rows: T[];
  columns: TableColumnDef<T>[];
  caption: string;
  emptyText?: string;
}) {
  if (rows.length === 0) {
    return (
      <div className="rounded-xl border border-border bg-surface p-8 text-center text-sm text-muted">
        {emptyText}
      </div>
    );
  }

  return (
    <div
      className="nb-table-container"
      tabIndex={0}
      role="region"
      aria-label={caption}
    >
      {/* Desktop horizontal table */}
      <table className="hidden md:table w-full border-collapse text-start text-sm">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr className="border-b border-border bg-surface-secondary text-xs uppercase tracking-wider text-muted">
            {columns.map((c) => (
              <th key={c.key} scope="col" className="px-4 py-3 text-start font-semibold">
                {c.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-separator">
          {rows.map((row, idx) => (
            <tr key={row._id || row.id || idx} className="hover:bg-surface-secondary/50 transition-colors">
              {columns.map((c) => (
                <td key={c.key} className="px-4 py-3 align-middle">
                  {c.render(row)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>

      {/* Mobile card stack */}
      <div className="md:hidden divide-y divide-separator">
        {rows.map((row, idx) => (
          <div key={row._id || row.id || idx} className="p-4 space-y-2">
            {columns.map((c) => (
              <div key={c.key} className="flex items-start justify-between gap-2 text-sm">
                <span className="font-medium text-muted">{c.header}</span>
                <div className="text-end">{c.render(row)}</div>
              </div>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}
