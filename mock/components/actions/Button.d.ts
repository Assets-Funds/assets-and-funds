import * as React from 'react';

/**
 * Botón de acción, rectangular y sin redondeo; una sola acción primaria por vista.
 * @startingPoint section="Componentes" subtitle="Botones y acciones" viewport="700x260"
 */
export interface ButtonProps { variant?: 'primary'|'secondary'|'outline'|'ghost'|'inverse'|'destructive'|'link'; size?: 'sm'|'md'|'lg'; iconLeft?: string; iconRight?: string; fullWidth?: boolean; disabled?: boolean; type?: 'button'|'submit'; onClick?: (e: any) => void; children?: React.ReactNode; style?: React.CSSProperties; }

export declare function Button(props: ButtonProps): React.JSX.Element;
