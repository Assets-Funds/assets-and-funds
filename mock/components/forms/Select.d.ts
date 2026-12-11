import * as React from 'react';

/**
 * Selector nativo con estilo del sistema.
 */
export interface SelectProps { label?: string; hint?: string; error?: string; options: (string | { value: string; label: string })[]; placeholder?: string; size?: 'sm'|'md'|'lg'; value?: string; onChange?: (e: any) => void; disabled?: boolean; style?: React.CSSProperties; }

export declare function Select(props: SelectProps): React.JSX.Element;
