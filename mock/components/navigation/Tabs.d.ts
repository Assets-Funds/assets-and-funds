import * as React from 'react';

/**
 * Pestañas subrayadas para secciones o segmentadas para periodos.
 */
export interface TabsProps { items: (string | { id: string; label: string; count?: number })[]; value: string; onChange?: (id: string) => void; variant?: 'underline'|'segmented'; size?: 'sm'|'md'; style?: React.CSSProperties; }

export declare function Tabs(props: TabsProps): React.JSX.Element;
