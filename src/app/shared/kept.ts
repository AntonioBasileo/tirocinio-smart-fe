import { HttpErrorResponse } from '@angular/common/http';
import { linkedSignal, Resource, Signal } from '@angular/core';

/** What is not there, or not to be seen, any more. */
export const isGone = (error: unknown) =>
  error instanceof HttpErrorResponse && (error.status === 403 || error.status === 404);

/**
 * The last answer about a key, kept while it is read again and when that fails, unless what was read
 * cannot be seen any more. Nothing passes from one key to another.
 */
export function kept<T>(
  key: Signal<string>,
  resource: Resource<T | undefined>,
): Signal<T | undefined> {
  return linkedSignal<{ key: string; value: T | undefined; gone: boolean }, T | undefined>({
    source: () => ({
      key: key(),
      value: resource.hasValue() ? resource.value() : undefined,
      gone: isGone(resource.error()),
    }),
    computation: ({ key, value, gone }, previous) =>
      value ?? (!gone && previous?.source.key === key ? previous.value : undefined),
  });
}
