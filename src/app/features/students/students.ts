import { Component, inject, signal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { Api } from '../../core/api';
import { StudentProfile } from '../../core/models';
import { LEVELS } from '../../shared/format';
import { Dialog, Pager, State } from '../../shared/ui';
import { RecommendationsList } from './recommendations-list';
import { Avatar } from '../../shared/avatar';
import { Button } from '../../shared/button';
import { PageHeader } from '../../shared/page-header';

/** The students who chose the logged-in professor. */
@Component({
  selector: 'app-students',
  styles: `
    article {
      display: flex;
      flex-direction: column;
      gap: 14px;
      min-width: 0;
    }
    h2 {
      margin: 0;
    }
    .actions {
      margin-top: auto;
    }
  `,
  imports: [Avatar, Button, Dialog, PageHeader, Pager, RecommendationsList, State],
  template: `
    <app-page-header heading="I tuoi studenti" kicker="Professore">
      <p subtitle>Per inviare una proposta, scegli un’offerta dalla pagina Offerte.</p>
    </app-page-header>
    <app-state
      [resource]="students"
      [empty]="students.hasValue() && !students.value().total"
      emptyText="Nessuno studente ti ha ancora scelto."
      emptyIcon="cap"
      (retry)="students.reload()"
    />
    @if (students.hasValue()) {
      <div class="grid">
        @for (student of students.value().items; track student.id) {
          <article class="card">
            <div class="who">
              <app-avatar [person]="student" />
              <div>
                <h2>{{ student.firstName }} {{ student.lastName }}</h2>
                <span class="muted">
                  {{ student.email }} · {{ student.studentNumber }} ·
                  {{ levels[student.degreeLevel] }}
                </span>
              </div>
            </div>
            <ul class="chips" aria-label="Competenze">
              @for (skill of student.hardSkills; track skill) {
                <li class="chip">{{ skill }}</li>
              }
              @for (skill of student.softSkills; track skill) {
                <li class="chip soft-skill">{{ skill }}</li>
              }
            </ul>
            <div class="actions">
              <button type="button" appButton icon="spark" (click)="selected.set(student)">
                Offerte suggerite dall’IA&ngsp;<span class="visually-hidden"
                  >per {{ student.firstName }} {{ student.lastName }}</span
                >
              </button>
            </div>
          </article>
        }
      </div>
      <app-pager [(page)]="page" [total]="students.value().total" [size]="size" />
    }
    @if (selected(); as student) {
      <app-dialog
        [heading]="'Suggerimenti per ' + student.firstName + ' ' + student.lastName"
        (closed)="selected.set(null)"
      >
        <app-recommendations [studentId]="student.id" />
      </app-dialog>
    }
  `,
})
export class Students {
  private readonly api = inject(Api);
  protected readonly levels = LEVELS;
  protected readonly size = 12;
  protected readonly page = signal(0);
  protected readonly students = rxResource({
    params: () => this.page(),
    stream: ({ params }) => this.api.students({ page: params, size: this.size }),
  });
  protected readonly selected = signal<StudentProfile | null>(null);
}
