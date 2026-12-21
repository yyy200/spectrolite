/** Narrowest zoom, in STFT columns. */
const MIN_SPAN = 40;

/** The visible stretch of time, measured in full-resolution STFT columns. */
export class View {
  start = 0;
  span = 1;
  total = 1;
  /** While true, the view keeps showing the whole file as its length becomes known. */
  private fitted = true;

  reset(): void {
    this.total = 1;
    this.fit();
  }

  fit(): void {
    this.fitted = true;
    this.set(0, this.total);
  }

  setTotal(total: number): void {
    this.total = Math.max(total, 1);
    if (this.fitted) this.set(0, this.total);
    else this.set(this.start, this.span);
  }

  /** Scales the span by `factor`, keeping the column at `x` (0..1 across the plot) in place. */
  zoomAt(x: number, factor: number): void {
    const anchor = this.start + x * this.span;
    const span = this.clampSpan(this.span * factor);
    this.fitted = span >= this.total;
    this.set(anchor - x * span, span);
  }

  /** Moves by a fraction of the visible width. */
  panBy(fraction: number): void {
    this.set(this.start + fraction * this.span, this.span);
  }

  toColumn(x: number): number {
    return this.start + x * this.span;
  }

  toX(column: number): number {
    return (column - this.start) / this.span;
  }

  private clampSpan(span: number): number {
    return Math.min(Math.max(span, MIN_SPAN), this.total);
  }

  private set(start: number, span: number): void {
    this.span = this.clampSpan(span);
    this.start = Math.min(Math.max(start, 0), this.total - this.span);
  }
}
