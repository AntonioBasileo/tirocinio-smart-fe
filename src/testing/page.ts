import { Location } from '@angular/common';
import { HttpBackend, HttpErrorResponse, HttpRequest, HttpResponse } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
  TestRequest,
} from '@angular/common/http/testing';
import { Type } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { By, Title } from '@angular/platform-browser';
import { convertToParamMap, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { asapScheduler, observeOn, of, throwError } from 'rxjs';
import { vi } from 'vitest';
import { appConfig } from '../app/app.config';
import { AppFeatures, AppRules, Role, User } from '../app/core/models';
import { BROWSER_NAVIGATE, OAuth } from '../app/core/oauth';
import { demoConfig } from '../demo/demo.config';

/**
 * Helpers for the tests of the pages: the real routes, guards and interceptor of the application run
 * against an HTTP back end played by the test. No request leaves the process.
 */

const WAIT = { interval: 2, timeout: 2000 };

/**
 * jsdom has no modal dialogs: just what the application uses of them. As in browsers, the event
 * comes after the window has closed, not while it does.
 */
export function stubDialogs(): void {
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function () {
    if (this.open) {
      this.open = false;
      setTimeout(() => this.dispatchEvent(new Event('close')));
    }
  };
}

export const userOf = (role: Role): User => ({
  id: `u-${role}`,
  email: `${role.toLowerCase()}@example.test`,
  firstName: 'Nome',
  lastName: role,
  role,
  hostOrganizationId: role === 'HOST_TUTOR' ? 'c-1' : null,
});

/** What the admin and the installation have chosen, as the server gives it at that moment. */
interface Installation {
  features: Partial<AppFeatures>;
  rules: Partial<AppRules>;
  /** The content of `ente.json`, null when there is no such file. */
  organization: unknown;
  /** How many times the configuration has been read. */
  reads: number;
}

/** That of the running test, which may change it at any time. By itself it chooses nothing. */
export let installation: Installation;

/** The options of `installation` that a test starts with. */
export type Choices = Partial<Pick<Installation, 'features' | 'rules' | 'organization'>>;

/**
 * The configuration and the organization are read by every page, without being what its test is
 * about: they are answered here, and every other request by the test. `manual` leaves the
 * configuration to the test too.
 */
function installationBackend(manual: boolean) {
  // The same object plays both parts.
  const others = TestBed.inject(HttpTestingController) as unknown as HttpBackend;
  const answer = (body: unknown) =>
    of(new HttpResponse({ status: 200, body: structuredClone(body) })).pipe(
      observeOn(asapScheduler),
    );
  const chosen = installation;
  return {
    handle(request: HttpRequest<unknown>) {
      if (request.url === '/api/app-config' && !manual) {
        chosen.reads++;
        return answer({ features: chosen.features, rules: chosen.rules });
      }
      if (request.url === 'branding/ente.json') {
        return chosen.organization === null
          ? throwError(() => new HttpErrorResponse({ status: 404 }))
          : answer(chosen.organization);
      }
      return others.handle(request);
    },
  };
}

/** Addresses for which the page would have been left, such as those of the authorization. */
export let left: string[] = [];

export function configure(choices: Choices = {}, manual = false): void {
  stubDialogs();
  // The colours of the organization of another test are on the page itself.
  document.documentElement.removeAttribute('style');
  installation = { features: {}, rules: {}, organization: null, reads: 0, ...choices };
  sessionStorage.clear();
  // A new list, that what a previous test has left behind cannot reach.
  const addresses: string[] = [];
  left = addresses;
  TestBed.configureTestingModule({
    providers: [
      // With the interceptors of the application, in their order.
      ...appConfig.providers,
      provideHttpClientTesting(),
      { provide: HttpBackend, useFactory: () => installationBackend(manual) },
      { provide: BROWSER_NAVIGATE, useValue: (url: string) => addresses.push(url) },
    ],
  });
}

/**
 * Signs in through the exchange of the code, as after the redirect of the back end, which may tell
 * how many seconds are left before the sign-in ends.
 */
export function signIn(access = 'access-1', refresh = 'refresh-1', secondsLeft?: number): void {
  sessionStorage.setItem('oauth.attempt', JSON.stringify({ state: 's', verifier: 'v' }));
  TestBed.inject(OAuth)
    .redeem(convertToParamMap({ code: 'c', state: 's', iss: location.origin }))
    .subscribe();
  TestBed.inject(HttpTestingController)
    .expectOne('/api/oauth/token')
    .flush({
      access_token: access,
      refresh_token: refresh,
      expires_in: 600,
      ...(secondsLeft === undefined ? {} : { login_expires_in: secondsLeft }),
    });
}

const clean = (text: string | null | undefined) => (text ?? '').replace(/\s+/g, ' ').trim();

/** The name of a control for who listens to the page: what is only drawn is left out. */
export function nameOf(control: Element): string {
  const copy = control.cloneNode(true) as Element;
  copy.querySelectorAll('[aria-hidden=true]').forEach((item) => item.remove());
  return control.getAttribute('aria-label') ?? clean(copy.textContent);
}

/** The width of the window, below or above the one of the menu, until `change` or the next test. */
export function stubWidth(narrow: boolean) {
  const media = Object.assign(new EventTarget(), { matches: narrow });
  vi.stubGlobal('matchMedia', () => media);
  return {
    change(matches: boolean) {
      media.matches = matches;
      media.dispatchEvent(Object.assign(new Event('change'), { matches }));
    },
  };
}

export class TestPage {
  /** Missing with the back end of the demo. */
  private readonly http = TestBed.inject(HttpTestingController, null, { optional: true })!;

  private constructor(private readonly harness: RouterTestingHarness) {}

  /** No page yet: for the tests that prepare the session by themselves, after `configure`. */
  static async create(): Promise<TestPage> {
    return new TestPage(await RouterTestingHarness.create());
  }

  /** Starts a navigation, which may wait for requests. */
  goTo(url: string): void {
    TestBed.inject(Router).navigateByUrl(url);
  }

  /** Opens an address as the user of the given role, or as a visitor without a token. */
  static async open(
    url: string,
    role: Role | null,
    secondsLeft?: number,
    choices?: Choices,
  ): Promise<TestPage> {
    configure(choices);
    if (role) {
      signIn(undefined, undefined, secondsLeft);
    }
    const page = new TestPage(await RouterTestingHarness.create());
    let arrived = false;
    const navigation = page.harness.navigateByUrl(url).finally(() => (arrived = true));
    // The pages outside the login do not ask who the user is.
    await vi.waitFor(() => {
      const [session] = page.http.match('/api/me');
      if (session && role) {
        session.flush(userOf(role));
      } else if (!arrived) {
        throw new Error(`${url} has not been opened`);
      }
    }, WAIT);
    await navigation;
    return page;
  }

  /** Opens the application as `npm run demo` does, with its back end in memory. */
  static async openDemo(url: string): Promise<TestPage> {
    stubDialogs();
    TestBed.configureTestingModule({
      providers: [...appConfig.providers, ...demoConfig.providers],
    });
    const page = new TestPage(await RouterTestingHarness.create());
    await page.harness.navigateByUrl(url);
    return page;
  }

  get root(): HTMLElement {
    return this.harness.fixture.nativeElement;
  }

  get url(): string {
    return TestBed.inject(Router).url;
  }

  get text(): string {
    return clean(this.root.textContent);
  }

  /** The next request with this method and path, once the page sends it. */
  request(method: string, path: string): Promise<TestRequest> {
    return vi.waitFor(() => {
      const [found] = this.http.match((r) => r.method === method && r.url === path);
      if (!found) {
        throw new Error(`No request ${method} ${path}. On screen: ${this.text.slice(0, 600)}`);
      }
      return found;
    }, WAIT);
  }

  async reply(method: string, path: string, body: unknown): Promise<TestRequest> {
    const request = await this.request(method, path);
    request.flush(body as object);
    return request;
  }

  async fail(method: string, path: string, status: number, code?: string): Promise<TestRequest> {
    const request = await this.request(method, path);
    request.flush({ status, code }, { status, statusText: 'Error' });
    return request;
  }

  /** Refuses a request as the validation of the back end does, because of one field. */
  async refuseField(method: string, path: string, field: string): Promise<TestRequest> {
    const request = await this.request(method, path);
    const errors = [{ field, code: 'VALIDATION_ERROR' }];
    request.flush(
      { status: 422, code: 'VALIDATION_ERROR', errors },
      { status: 422, statusText: 'Error' },
    );
    return request;
  }

  /** Requests sent and not answered yet, apart from the notifications of the frame. */
  pendingRequests(): string[] {
    return this.http
      .match((r) => r.url !== '/api/notifications')
      .map(({ request }) => `${request.method} ${request.url}`);
  }

  async see(text: string | RegExp): Promise<void> {
    await vi.waitFor(() => {
      const found = typeof text === 'string' ? this.text.includes(text) : text.test(this.text);
      if (!found) {
        throw new Error(`Not on screen: ${text}. On screen: ${this.text.slice(0, 1500)}`);
      }
    }, WAIT);
  }

  async arrive(url: string): Promise<void> {
    await vi.waitFor(() => {
      if (this.url !== url) {
        throw new Error(`Expected to be on ${url}, but on ${this.url}`);
      }
    }, WAIT);
  }

  /** Lets the page react to what has just happened. */
  async settle(): Promise<void> {
    for (let turn = 0; turn < 3; turn++) {
      await new Promise((resolve) => setTimeout(resolve));
      TestBed.tick();
    }
  }

  buttons(name: string | RegExp, within: ParentNode = this.root): HTMLButtonElement[] {
    return [...within.querySelectorAll('button')].filter((button) => {
      const label = nameOf(button);
      return typeof name === 'string' ? label === name : name.test(label);
    });
  }

  button(name: string | RegExp, within?: ParentNode): HTMLButtonElement {
    const [found] = this.buttons(name, within);
    if (!found) {
      throw new Error(`No button ${name}. On screen: ${this.text.slice(0, 1500)}`);
    }
    return found;
  }

  async click(name: string | RegExp, within?: ParentNode): Promise<void> {
    const button = this.button(name, within);
    if (button.disabled) {
      throw new Error(`The button ${name} is disabled`);
    }
    button.click();
    await this.settle();
  }

  /** The control with this label. */
  field(label: string): HTMLInputElement {
    const found = [...this.root.querySelectorAll('label')].find(
      (item) => clean(item.textContent) === label,
    );
    const control = found && this.root.querySelector(`#${found.htmlFor}`);
    if (!control) {
      throw new Error(`No field ${label}`);
    }
    return control as HTMLInputElement;
  }

  /** Fills a control and leaves it, as a user does. */
  async fill(label: string, value: string): Promise<void> {
    const control = this.field(label);
    control.focus();
    control.value = value;
    control.dispatchEvent(new Event('input', { bubbles: true }));
    control.dispatchEvent(new Event('change', { bubbles: true }));
    control.blur();
    await this.settle();
  }

  /** Presses Enter in a control. True if the browser would go on, such as sending the form. */
  pressEnter(label: string): boolean {
    const event = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
    return this.field(label).dispatchEvent(event);
  }

  /** The values of a list, and the one that is chosen. */
  choices(label: string): { values: string[]; chosen: string } {
    const field = this.field(label);
    return {
      values: [...field.querySelectorAll('option')].map(({ value }) => value),
      chosen: field.value,
    };
  }

  /** The card or the table row that contains a text. */
  block(text: string): HTMLElement {
    const found = [...this.root.querySelectorAll<HTMLElement>('.card, tbody tr')]
      .filter((item) => clean(item.textContent).includes(text))
      .at(-1);
    if (!found) {
      throw new Error(`No block with ${text}`);
    }
    return found;
  }

  /** Refuses the value of a field with its reason, as the validation of the back end does. */
  async refuseValue(method: string, path: string, field: string, code: string): Promise<void> {
    const request = await this.request(method, path);
    request.flush(
      { status: 422, code: 'VALIDATION_ERROR', errors: [{ field, code }] },
      { status: 422, statusText: 'Error' },
    );
  }

  /** Chooses one of the radio buttons of a group, given by its title, by the label it has. */
  async pick(group: string, label: string): Promise<void> {
    this.radios(group)
      .find((radio) => clean(radio.closest('label')!.textContent) === label)!
      .click();
    await this.settle();
  }

  radios(group: string): HTMLInputElement[] {
    const found = [...this.root.querySelectorAll('fieldset')].find(
      (item) => clean(item.querySelector('legend')?.textContent) === group,
    );
    if (!found) {
      throw new Error(`No group ${group}`);
    }
    return [...found.querySelectorAll<HTMLInputElement>('input[type=radio]')];
  }

  /** The component of this class on screen, to look at what it keeps. */
  component<T>(type: Type<T>): T | null {
    return this.harness.fixture.debugElement.query(By.directive(type))?.componentInstance ?? null;
  }

  /** Esc on the window on top, as browsers do: it closes, unless the page refuses, and tells whether it did. */
  async pressEsc(): Promise<boolean> {
    const window = [...this.root.querySelectorAll('dialog')].at(-1)!;
    const accepted = window.dispatchEvent(new Event('cancel', { cancelable: true }));
    if (accepted) {
      window.close();
    }
    await this.settle();
    return accepted;
  }

  get dialog(): HTMLDialogElement | null {
    return this.root.querySelector('dialog');
  }

  /** The window that asks for a confirmation, which may be inside another one. */
  get confirmation(): HTMLDialogElement | null {
    return this.root.querySelector('app-confirm-dialog dialog');
  }

  alerts(): string[] {
    return [...this.root.querySelectorAll('[role=alert]')].map((item) => clean(item.textContent));
  }
}

export const httpError = (status: number, code?: string, detail?: string) =>
  new HttpErrorResponse({ status, error: code || detail ? { code, detail } : null });

/** What the application writes on the console from now on. */
export function recordConsole(): unknown[][] {
  const written: unknown[][] = [];
  for (const method of ['log', 'info', 'warn', 'error', 'debug'] as const) {
    vi.spyOn(console, method).mockImplementation((...data) => void written.push(data));
  }
  return written;
}

/** The places, apart from the memory, where a secret can be found. */
export function tracesOf(secret: string, written: unknown[][] = []): string[] {
  const location = TestBed.inject(Location);
  const controls = [...document.querySelectorAll<HTMLInputElement>('input, textarea, select')];
  const places: Record<string, unknown> = {
    page: document.documentElement.outerHTML,
    controls: controls.map(({ value }) => value),
    title: [TestBed.inject(Title).getTitle(), document.title],
    address: [location.path(true), TestBed.inject(Router).url, window.location.href, ...left],
    history: [location.getState(), window.history.state],
    localStorage: { ...localStorage },
    sessionStorage: { ...sessionStorage },
    cookie: document.cookie,
    console: written.map((data) => data.map(String)),
  };
  return Object.keys(places).filter((place) => {
    const content = JSON.stringify(places[place]) ?? '';
    return content.includes(secret) || content.includes(encodeURIComponent(secret));
  });
}
