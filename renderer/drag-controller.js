'use strict';

// Dependencies are injected by app.js; methods stay bound for DOM/media callbacks.
window.FloatRecord.DragController = class DragController {
  constructor({ $, desktop, interaction, positionSettings, state }) {
    this.$ = $;
    this.desktop = desktop;
    this.interaction = interaction;
    this.positionSettings = positionSettings;
    this.state = state;
    this.dragHub = document.querySelector('.hex-hub');
  }

  dragPoint = (event) => {
    return this.desktop
      ? { x: event.screenX, y: event.screenY }
      : { x: event.clientX, y: event.clientY };
  };

  updateDrag = (event) => {
    if (
      !this.interaction.drag ||
      (event.pointerId !== undefined && event.pointerId !== this.interaction.drag.pointerId)
    ) {
      return;
    }
    const point = this.dragPoint(event);
    if (
      ![point.x, point.y, this.interaction.drag.x, this.interaction.drag.y].every(Number.isFinite)
    ) {
      return;
    }
    const dx = point.x - this.interaction.drag.x,
      dy = point.y - this.interaction.drag.y;
    if (Math.hypot(dx, dy) > 5) {
      this.interaction.drag.moved = true;
    }
    if (!this.interaction.drag.moved) {
      return;
    }
    this.interaction.suppressLogoClick = true;
    clearTimeout(this.state.clickTimer);
    if (this.desktop?.role === 'float') {
      return;
    }
    const rect = this.$('floatModule').getBoundingClientRect();
    this.$('floatModule').style.left =
      `${Math.max(0, Math.min(innerWidth - rect.width, this.interaction.drag.left + dx))}px`;
    this.$('floatModule').style.top =
      `${Math.max(0, Math.min(innerHeight - rect.height, this.interaction.drag.top + dy))}px`;
    if (!this.$('settingsPanel').hidden) {
      this.positionSettings();
    }
  };

  endDrag = (event) => {
    if (
      !this.interaction.drag ||
      (event?.pointerId !== undefined && event.pointerId !== this.interaction.drag.pointerId)
    ) {
      return;
    }
    if (event?.type === 'pointerup') {
      this.updateDrag(event);
    }
    this.interaction.drag = null;
    if (this.desktop?.role === 'float') {
      this.desktop.drag(false);
    }
    // Keep suppression through the click synthesized immediately after pointerup.
    setTimeout(() => {
      if (!this.interaction.drag) {
        this.interaction.suppressLogoClick = false;
      }
    }, 0);
  };

  install = () => {
    this.dragHub.addEventListener('pointerdown', (event) => {
      if (event.button !== 0 || this.interaction.drag || this.desktop?.role === 'settings') {
        return;
      }
      const rect = this.$('floatModule').getBoundingClientRect();
      const point = this.dragPoint(event);
      this.interaction.drag = {
        ...point,
        left: rect.left,
        top: rect.top,
        moved: false,
        pointerId: event.pointerId,
      };
      this.interaction.suppressLogoClick = false;
      clearTimeout(this.state.clickTimer);
      event.target.setPointerCapture(event.pointerId);
      if (this.desktop?.role === 'float') {
        this.desktop.drag(true);
      }
    });
    this.dragHub.addEventListener('pointermove', this.updateDrag);
    this.dragHub.addEventListener('pointerup', this.endDrag);
    this.dragHub.addEventListener('pointercancel', this.endDrag);
    this.dragHub.addEventListener('lostpointercapture', this.endDrag);
    window.addEventListener('resize', () => {
      if (this.desktop) {
        return;
      }
      const rect = this.$('floatModule').getBoundingClientRect();
      if (!this.state.closed) {
        this.$('floatModule').style.left =
          `${Math.max(0, Math.min(innerWidth - rect.width, rect.left))}px`;
        this.$('floatModule').style.top =
          `${Math.max(0, Math.min(innerHeight - rect.height, rect.top))}px`;
      }
      if (!this.$('settingsPanel').hidden) {
        this.positionSettings();
      }
    });
  };
};
