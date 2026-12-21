/** Plays the original file and reports position changes. */
export class Player {
  private readonly audio = new Audio();

  /** `onChange` runs every frame during playback, and after seeks and play or pause. */
  constructor(private readonly onChange: () => void) {
    this.audio.addEventListener('play', () => this.tick());
    for (const type of ['pause', 'seeked', 'ended']) this.audio.addEventListener(type, onChange);
  }

  get playing(): boolean {
    return !this.audio.paused;
  }

  get time(): number {
    return this.audio.currentTime;
  }

  load(file: File): void {
    this.audio.pause();
    URL.revokeObjectURL(this.audio.src);
    this.audio.src = URL.createObjectURL(file);
  }

  toggle(): void {
    if (this.audio.paused) {
      // Rejects if another file is loaded before playback starts, which needs no handling.
      this.audio.play().catch((error: unknown) => console.warn('playback did not start', error));
    } else {
      this.audio.pause();
    }
  }

  seek(seconds: number): void {
    this.audio.currentTime = seconds;
  }

  private tick(): void {
    this.onChange();
    if (this.playing) requestAnimationFrame(() => this.tick());
  }
}
