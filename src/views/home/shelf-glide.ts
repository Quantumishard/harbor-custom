// All times are in milliseconds, velocities in layout pixels per millisecond.
const RAMP = 40;
const BRAKE = 80;

export class ShelfGlide {
  private start = 0;
  private duration = 0;
  private from = 0;
  private target = 0;
  private initial = 0;
  private cruise = 0;
  private velocity = 0;
  private lastStep = -Infinity;

  // Start repeated steps from the most recently drawn frame. A long
  // interruption or an axis change should accelerate again from rest.
  step(from: number, target: number, now: number, lastFrame: number, directional: boolean) {
    const interval = now - this.lastStep;
    const carry = directional && interval < 310 && now - lastFrame < 60;
    this.retarget(from, target, carry ? lastFrame : now, carry ? interval : 0);
    this.lastStep = directional ? now : -Infinity;
  }

  retarget(from: number, target: number, time: number, interval: number) {
    this.from = from;
    this.target = target;
    this.start = time;
    const distance = target - from;
    this.initial = interval > 0 && this.velocity * distance > 0 ? this.velocity : 0;
    // At a steady repeat rate the next press arrives just before braking.
    // Integrate both ramps so the last press lands exactly on the selected card.
    this.duration = (interval > 0 ? Math.max(80, Math.min(230, interval)) : 230) + BRAKE;
    if ((Math.abs(this.initial) * RAMP) / 2 > Math.abs(distance)) this.initial = 0;
    this.cruise = (distance - (this.initial * RAMP) / 2) / (this.duration - (RAMP + BRAKE) / 2);
    this.velocity = this.initial;
  }

  // A late catalog row can move both endpoints without changing the
  // distance left to travel, the current speed or the landing time.
  rebase(target: number) {
    this.from += target - this.target;
    this.target = target;
  }

  position(time: number) {
    const elapsed = Math.max(0, time - this.start);
    const remaining = this.duration - elapsed;
    if (remaining <= 0) {
      this.velocity = 0;
      return this.target;
    }
    if (elapsed < RAMP) {
      this.velocity = this.initial + ((this.cruise - this.initial) * elapsed) / RAMP;
      return this.from + ((this.initial + this.velocity) * elapsed) / 2;
    }
    if (remaining < BRAKE) {
      this.velocity = (this.cruise * remaining) / BRAKE;
      return this.target - (this.velocity * remaining) / 2;
    }
    this.velocity = this.cruise;
    return this.target - this.cruise * (remaining - BRAKE / 2);
  }
}
