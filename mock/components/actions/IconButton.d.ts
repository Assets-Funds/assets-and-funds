import * as React from 'react';

/**
 * Botón cuadrado solo con icono para barras de herramientas; `label` obligatorio por accesibilidad.
 */
export interface IconButtonProps { icon: string; label: string; variant?: 'ghost'|'outline'|'primary'; size?: 'sm'|'md'|'lg'; badge?: boolean; disabled?: boolean; onClick?: (e: any) => void; style?: React.CSSProperties; }

export declare function IconButton(props: IconButtonProps): React.JSX.Element;
