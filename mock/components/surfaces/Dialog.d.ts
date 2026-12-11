import * as React from 'react';

/**
 * Diálogo modal para confirmar operaciones.
 */
export interface DialogProps { open: boolean; onClose?: () => void; title?: React.ReactNode; description?: React.ReactNode; children?: React.ReactNode; footer?: React.ReactNode; width?: number; }

export declare function Dialog(props: DialogProps): React.JSX.Element;
