import { Component, computed, input, WritableSignal } from '@angular/core';
import { FieldTree, required, SchemaPath, validate } from '@angular/forms/signals';
import { firstValueFrom, Observable } from 'rxjs';
import { errorMessage } from '../core/http';

/**
 * Submission of a signal form: it shows the error of a failed request, and on invalid data it moves
 * the focus to the first wrong field.
 */
export function submission(request: () => Observable<unknown>, error: WritableSignal<string>) {
  return {
    action: async () => {
      error.set('');
      try {
        await firstValueFrom(request(), { defaultValue: null });
      } catch (failure) {
        error.set(errorMessage(failure));
      }
      return undefined;
    },
    onInvalid: (field: FieldTree<unknown>) =>
      field().errorSummary()[0]?.fieldTree().focusBoundControl(),
  };
}

/** A mandatory text: spaces alone do not count. */
export function requiredText(path: SchemaPath<string>, message: string): void {
  required(path, { message });
  validate(path, ({ value }) =>
    value() && !value().trim() ? { kind: 'blank', message } : undefined,
  );
}

/** The first error of a field, once the user has been on it. */
@Component({
  selector: 'app-field-error',
  template: `@if (message(); as text) {
    <p class="error" role="alert">{{ text }}</p>
  }`,
  styles: `
    :host:empty {
      display: none;
    }
  `,
})
export class FieldError {
  readonly field = input.required<FieldTree<string> | FieldTree<number>>();

  protected readonly message = computed(() => {
    const state = this.field()();
    return state.touched() ? (state.errors()[0]?.message ?? '') : '';
  });
}
