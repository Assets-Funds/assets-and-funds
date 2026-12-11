import * as React from 'react';

/**
 * Opción exclusiva; el único elemento circular del sistema.
 */
export interface RadioProps { checked?: boolean; onChange?: (value: string) => void; name?: string; value: string; label?: React.ReactNode; description?: string; disabled?: boolean; style?: React.CSSProperties; }

export declare function Radio(props: RadioProps): React.JSX.Element;
