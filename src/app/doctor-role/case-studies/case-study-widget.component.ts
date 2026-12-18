import { Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterModule } from '@angular/router';
import { switchMap, of } from 'rxjs';
import { ResearchCaseService, ResearchDashboard, OUTCOME_LABELS, CLOSE_REASON_LABELS } from '../../services/research-case.service';

/**
 * Doctor dashboard card: auto-built case studies. Renders nothing unless the
 * logged-in doctor is a research doctor.
 */
@Component({
  selector: 'app-case-study-widget',
  standalone: true,
  imports: [CommonModule, RouterModule],
  templateUrl: './case-study-widget.component.html',
  styleUrls: ['./case-studies.css'],
})
export class CaseStudyWidgetComponent implements OnInit {
  enabled = false;
  loading = true;
  error = '';
  data?: ResearchDashboard;
  outcomeLabels = OUTCOME_LABELS;
  closeLabels = CLOSE_REASON_LABELS;

  constructor(private svc: ResearchCaseService) {}

  ngOnInit(): void {
    this.svc.me().pipe(
      switchMap((me) => {
        this.enabled = me.isResearchDoctor;
        return me.isResearchDoctor ? this.svc.dashboard() : of(null);
      }),
    ).subscribe({
      next: (d) => { if (d) this.data = d; this.loading = false; },
      error: () => { this.error = 'Could not load case studies'; this.loading = false; },
    });
  }

  refresh(): void {
    this.loading = true;
    this.svc.dashboard(true).subscribe({
      next: (d) => { this.data = d; this.loading = false; },
      error: () => { this.error = 'Could not load case studies'; this.loading = false; },
    });
  }
}
