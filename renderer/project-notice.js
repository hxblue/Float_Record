'use strict';

window.ProjectNotice = class ProjectNotice {
  constructor(element) {
    this.element = element;
    this.timer = null;
  }

  show = (message = '', { durationMs = 0 } = {}) => {
    // A new message owns its lifetime; an earlier success must not dismiss a later error.
    this.dispose();
    this.element.textContent = message;
    this.element.hidden = !message;
    if (message && durationMs > 0) {
      this.timer = setTimeout(() => this.show(), durationMs);
    }
  };

  dispose = () => {
    clearTimeout(this.timer);
    this.timer = null;
  };
};
