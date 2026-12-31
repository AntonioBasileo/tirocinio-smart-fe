import { booleanAttribute, Component, ElementRef, input, viewChild } from '@angular/core';
import { StatusBadge } from './status-badge';

/**
 * The top of a page: where it belongs, its title and, as content, its actions. A sentence below the
 * title goes in an element with the `subtitle` attribute.
 */
@Component({
  selector: 'app-page-header',
  imports: [StatusBadge],
  template: `
    <header class="page-header">
      <div class="words">
        @if (kicker()) {
          <p class="kicker">{{ kicker() }}</p>
        }
        <h1 #title tabindex="-1">
          {{ heading() }}
          @if (ai()) {
            <app-badge tone="ai">IA</app-badge>
          }
        </h1>
        <ng-content select="[subtitle]" />
      </div>
      <div class="tools"><ng-content /></div>
    </header>
  `,
  styles: `
    :host {
      display: block;
    }
    header {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 16px;
      margin-bottom: 24px;
      padding-bottom: 18px;
      border-bottom: 2px solid var(--ink);
    }
    .words {
      min-width: 0;
      ::ng-deep [subtitle] {
        margin: 4px 0 0;
        color: var(--muted);
      }
    }
    .kicker {
      margin: 0;
      color: var(--kicker);
      font-size: 12px;
      font-weight: 700;
      letter-spacing: 0.1em;
      text-transform: uppercase;
    }
    h1 {
      margin: 0;
      font: 600 40px/1.2 var(--font-display);
    }
    /* Buttons next to each other are as large as the largest of them. */
    .tools {
      display: grid;
      grid-auto-flow: column;
      grid-auto-columns: 1fr;
      align-items: end;
      gap: 8px;
    }
    @media (max-width: 760px) {
      h1 {
        font-size: 30px;
      }
      .tools {
        width: 100%;
        grid-auto-flow: row;
        grid-template-columns: repeat(auto-fit, minmax(min(220px, 100%), 1fr));
      }
    }
  `,
})
export class PageHeader {
  readonly heading = input.required<string>();
  readonly kicker = input('');
  /** What is below comes from the artificial intelligence. */
  readonly ai = input(false, { transform: booleanAttribute });

  private readonly title = viewChild.required<ElementRef<HTMLElement>>('title');

  focusTitle(): void {
    this.title().nativeElement.focus();
  }
}
