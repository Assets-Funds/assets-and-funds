import * as React from 'react';

/**
 * Tabla de posiciones y movimientos con regla fuerte en cabecera y filetes finos.
 * @startingPoint section="Componentes" subtitle="Datos financieros" viewport="700x420"
 */
export interface DataTableProps { columns: { key: string; label: string; align?: 'left'|'right'|'center'; width?: number|string; wrap?: boolean; render?: (value: any, row: any) => React.ReactNode }[]; rows: any[]; rowKey?: string; dense?: boolean; onRowClick?: (row: any) => void; footer?: Record<string, React.ReactNode>; style?: React.CSSProperties; }

export declare function DataTable(props: DataTableProps): React.JSX.Element;
