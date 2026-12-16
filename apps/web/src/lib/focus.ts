/**
 * For `onCloseAutoFocus`. A menu hands focus back to its button once its closing animation ends; by
 * then the chosen action may have focused something else, such as the composer, which must keep it.
 */
export function keepNewFocus(event: Event): void {
  const active = document.activeElement;
  if (active && active !== document.body) event.preventDefault();
}
