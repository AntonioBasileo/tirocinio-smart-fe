import { Component, inject } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { AppConfig } from './core/app-config';
import { Branding } from './core/branding';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet],
  template: '<router-outlet />',
})
export class App {
  constructor() {
    // Read at the start, for every page.
    inject(Branding);
    inject(AppConfig);
  }
}
