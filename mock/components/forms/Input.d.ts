import * as React from 'react';

/**
 * Campo de texto con etiqueta, ayuda y error; cifras con numerales tabulares.
 */
export interface InputProps { label?: string; hint?: string; error?: string; prefix?: React.ReactNode; suffix?: React.ReactNode; size?: 'sm'|'md'|'lg'; value?: string; placeholder?: string; type?: string; disabled?: boolean; onChange?: (e: any) => void; style?: React.CSSProperties; inputStyle?: React.CSSProperties; }

export declare function Input(props: InputProps): React.JSX.Element;
