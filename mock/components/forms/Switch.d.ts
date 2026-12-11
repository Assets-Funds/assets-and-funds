import * as React from 'react';

/**
 * Interruptor rectangular para ajustes que se aplican al instante.
 */
export interface SwitchProps { checked?: boolean; onChange?: (checked: boolean) => void; label?: React.ReactNode; disabled?: boolean; style?: React.CSSProperties; }

export declare function Switch(props: SwitchProps): React.JSX.Element;
