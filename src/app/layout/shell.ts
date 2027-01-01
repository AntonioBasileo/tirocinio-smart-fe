import { DOCUMENT } from '@angular/common';
import {
  afterRenderEffect,
  Component,
  computed,
  effect,
  ElementRef,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import {
  NavigationEnd,
  NavigationSkipped,
  Router,
  RouterLink,
  RouterLinkActive,
  RouterOutlet,
} from '@angular/router';
import { filter, fromEvent, interval, map, merge, take, tap } from 'rxjs';
import { errorMessage } from '../core/http';
import { AppConfig } from '../core/app-config';
import { AppFeatures, Role } from '../core/models';
import { notificationText } from '../core/notification-text';
import { Notifications } from '../core/notifications';
import { OAuth } from '../core/oauth';
import { Session } from '../core/session';
import { Avatar } from '../shared/avatar';
import { Button, IconButton } from '../shared/button';
import { ROLES } from '../shared/format';
import { Icon, IconName } from '../shared/icon';
import { Logo } from '../shared/logo';
import { SessionWarning } from '../shared/session-warning';
import { PasswordDialog } from './password-dialog';
import { Writes } from '../core/writes';
import { PAGES } from '../core/permissions';
import { OrganizationMark } from '../shared/organization-mark';

interface NavItem {
  label: string;
  path: string;
  icon: IconName;
  roles: Role[];
  ai?: boolean;
  /** Shown only while the feature is on. */
  feature?: keyof AppFeatures;
}

const NOTIFICATIONS = '/notifiche';

const ITEMS: NavItem[] = [
  {
    label: 'Soggetti ospitanti',
    path: '/soggetti-ospitanti',
    icon: 'building',
    roles: PAGES.hostOrganizations,
  },
  { label: 'Tirocini', path: '/tirocini', icon: 'case', roles: PAGES.internships },
  { label: 'Registro presenze', path: '/registro', icon: 'register', roles: PAGES.myRegister },
  { label: 'Tirocinanti', path: '/tirocinanti', icon: 'cap', roles: PAGES.trainees },
  { label: 'Offerte', path: '/offerte', icon: 'offer', roles: PAGES.offers },
  {
    label: 'Per te',
    path: '/per-te',
    icon: 'spark',
    roles: PAGES.forYou,
    ai: true,
    feature: 'recommendations',
  },
  {
    label: 'Proposte',
    path: '/proposte',
    icon: 'send',
    roles: PAGES.proposals,
    feature: 'proposals',
  },
  {
    label: 'Feedback',
    path: '/feedback',
    icon: 'chat',
    roles: PAGES.feedback,
    feature: 'feedback',
  },
  { label: 'Profilo', path: '/profilo', icon: 'user', roles: PAGES.profile },
  { label: 'Utenti', path: '/utenti', icon: 'users', roles: PAGES.users },
  { label: 'Impostazioni', path: '/impostazioni', icon: 'settings', roles: PAGES.settings },
  { label: 'Notifiche', path: NOTIFICATIONS, icon: 'bell', roles: PAGES.notifications },
];

/** Below this width the menu is behind a button. */
const NARROW = '(max-width: 900px)';

/** How often the clock is read, to know when the data has to go. */
const CHECK_MS = 15_000;

/** Frame of the pages after login: navigation, notifications and routed content. */
@Component({
  selector: 'app-shell',
  host: { '(window:beforeunload)': 'warn($event)' },
  imports: [
    Avatar,
    Button,
    Icon,
    IconButton,
    Logo,
    OrganizationMark,
    PasswordDialog,
    RouterLink,
    RouterLinkActive,
    RouterOutlet,
    SessionWarning,
  ],
  templateUrl: './shell.html',
  styleUrl: './shell.css',
})
export class Shell {
  private readonly session = inject(Session);
  private readonly router = inject(Router);
  private readonly oauth = inject(OAuth);
  protected readonly notifications = inject(Notifications);

  protected readonly user = this.session.user;
  protected readonly roles = ROLES;
  protected readonly notificationsPath = NOTIFICATIONS;
  private readonly url = toSignal(
    this.router.events.pipe(
      filter((event) => event instanceof NavigationEnd),
      // The menu follows what the admin has chosen.
      tap(() => this.config.reload()),
      map((event) => event.urlAfterRedirects),
    ),
    { initialValue: this.router.url },
  );
  /** The latest one not read, said in one line on every page but its own. */
  protected readonly notice = computed(() => {
    const latest = this.notifications.latest();
    const role = this.user()?.role;
    return latest && role && this.url() !== NOTIFICATIONS ? notificationText(latest, role) : null;
  });
  /** Only one of the two menus is in the page, so that no link is there twice. */
  private readonly media = inject(DOCUMENT).defaultView?.matchMedia?.(NARROW);
  protected readonly narrow = signal(this.media?.matches ?? false);
  protected readonly menuOpen = signal(false);
  private readonly drawer = viewChild<ElementRef<HTMLDialogElement>>('drawer');
  protected readonly changingPassword = signal(false);
  protected readonly passwordChanged = signal(this.session.takePasswordChanged());
  protected readonly logoutError = signal('');
  /** The time to copy after the end of the sign-in is over: nothing is left on screen. */
  protected readonly removed = signal(false);
  private readonly removedTitle = viewChild<ElementRef<HTMLElement>>('removedTitle');
  private readonly config = inject(AppConfig);

  protected readonly items = computed(() => {
    const role = this.user()?.role;
    return ITEMS.filter(
      (item) =>
        role &&
        item.roles.includes(role) &&
        (!item.feature || this.config.features()[item.feature]),
    );
  });
  /** The notifications have the bell at the top: in the drawer they come first. */
  protected readonly tabs = computed(() =>
    this.items().filter(({ path }) => path !== NOTIFICATIONS),
  );
  protected readonly drawerItems = computed(() => [
    ...this.items().filter(({ path }) => path === NOTIFICATIONS),
    ...this.tabs(),
  ]);
  protected readonly bellLabel = computed(() => {
    const count = this.notifications.count();
    return count ? `Notifiche, ${count} da leggere` : 'Notifiche';
  });

  constructor() {
    // Those of the previous user of this tab are not shown.
    this.notifications.set(null);
    const polling = this.notifications.listen
      .pipe(takeUntilDestroyed())
      .subscribe((unread) => this.notifications.set(unread));

    // The clock is compared, not a long timer counted, which stops while the computer sleeps; on
    // waking and on coming back to the tab it is read at once.
    const document = inject(DOCUMENT);
    const view = document.defaultView!;
    merge(
      interval(CHECK_MS),
      fromEvent(document, 'visibilitychange'),
      fromEvent(view, 'focus'),
      fromEvent(view, 'pageshow'),
    )
      .pipe(
        filter(() => this.oauth.isCopyOver()),
        take(1),
        takeUntilDestroyed(),
      )
      .subscribe(() => {
        polling.unsubscribe();
        // Removing the pages drops their data, windows included.
        this.removed.set(true);
        this.session.discard();
      });
    effect(() => this.removedTitle()?.nativeElement.focus());
    effect(() => {
      if (this.session.revoked()) {
        polling.unsubscribe();
        this.removed.set(true);
      }
    });

    if (this.media) {
      fromEvent<MediaQueryListEvent>(this.media, 'change')
        .pipe(takeUntilDestroyed())
        .subscribe(({ matches }) => {
          this.menuOpen.set(false);
          this.narrow.set(matches);
        });
    }
    // A page has been chosen, also the one already open.
    this.router.events
      .pipe(
        filter((event) => event instanceof NavigationEnd || event instanceof NavigationSkipped),
        takeUntilDestroyed(),
      )
      .subscribe(() => {
        // Closed before it leaves the page, so that the focus goes back to its button.
        this.drawer()?.nativeElement.close();
        this.menuOpen.set(false);
      });
    afterRenderEffect(() => {
      const drawer = this.drawer()?.nativeElement;
      if (drawer && !drawer.open) {
        drawer.showModal();
      }
    });
  }

  /** A new authorization, which comes back to this page. */
  protected signInAgain(): void {
    // After a revocation the browser may have stayed, and another attempt has to be asked.
    if (this.session.revoked()) {
      this.oauth.stayed();
    }
    this.oauth.authorize(this.router.url).catch(() => undefined);
  }

  private readonly writes = inject(Writes);

  /** Reloading or closing the tab while a window is waiting asks first, while signed in. */
  protected warn(event: Event): void {
    if (this.oauth.accessToken && this.writes.waiting()) {
      event.preventDefault();
    }
  }

  protected skipToContent(event: Event, main: HTMLElement): void {
    event.preventDefault();
    main.focus();
  }

  /** A click outside the drawer, on what darkens the page. */
  protected closeOnBackdrop(event: MouseEvent, drawer: HTMLDialogElement): void {
    if (event.target === drawer) {
      drawer.close();
    }
  }

  protected changePassword(): void {
    this.menuOpen.set(false);
    this.changingPassword.set(true);
  }

  protected logout(): void {
    this.menuOpen.set(false);
    this.logoutError.set('');
    this.session.logout().subscribe({
      next: () => this.router.navigateByUrl('/accedi'),
      // The session is still open: who leaves the computer must know.
      error: (error: unknown) =>
        this.logoutError.set(`Uscita non riuscita. ${errorMessage(error)}`),
    });
  }
}
