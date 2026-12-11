import * as React from 'react';

/**
 * Casilla cuadrada para aceptaciones y filtros.
 */
export interface CheckboxProps { checked?: boolean; onChange?: (checked: boolean) => void; label?: React.ReactNode; description?: string; disabled?: boolean; style?: React.CSSProperties; }

export declare function Checkbox(props: CheckboxProps): React.JSX.Element;
