/** Renegociar tem a mesma cor do botão da linha até a confirmação no modal. */
export const RENEGOTIATE_BUTTON =
  "border border-acao-renegociar bg-acao-renegociar text-acao-renegociar-foreground hover:bg-acao-renegociar-hover hover:text-acao-renegociar-foreground focus-visible:ring-acao-renegociar";

/** Contornado em verde (a cor primária). */
export const PRIMARY_OUTLINE_BUTTON = "border border-primary bg-background text-primary hover:bg-primary/10 hover:text-primary dark:text-tone-positivo dark:hover:text-tone-positivo";

export const ROW_ACTION_TONE = { renegotiate: RENEGOTIATE_BUTTON, "primary-outline": PRIMARY_OUTLINE_BUTTON } as const;
