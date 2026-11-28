import "./feedback.css";

/** Enable the shared, quiet feedback surface for an application shell. */
export function enableFeedbackTheme(): void {
  if (typeof document !== "undefined") {
    document.documentElement.dataset.feedbackStyle = "quiet";
  }
}
