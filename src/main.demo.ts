import { mergeApplicationConfig } from '@angular/core';
import { bootstrapApplication } from '@angular/platform-browser';
import { App } from './app/app';
import { appConfig } from './app/app.config';
import { demoConfig } from './demo/demo.config';

// Entry point of the `demo` configuration only: the fake data stays out of the other builds.
bootstrapApplication(App, mergeApplicationConfig(appConfig, demoConfig)).catch((err) =>
  console.error(err),
);
