import {
  Component,
  inject,
  OnInit,
  signal,
  ChangeDetectorRef,
  ViewChild,
  ElementRef,
  AfterViewInit
} from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { AuthService, UserProfile } from '../auth';
import { firstValueFrom } from 'rxjs';
import { AppComponent } from '../app';
import { IconComponent } from '../shared/icon';

declare var mapkit: any;

// Crawl photos now live on the share site, one gallery per crawl
const SHARE_GALLERIES: Record<string, string> = {
  "157f218e-f772-4804-a959-aea0e9b40498": "https://share.tamairnv.co.uk/e/ZkWryeYd8qk67rbs", // Beach
  "2d06af5b-c09c-4257-ac40-4b94468d1128": "https://share.tamairnv.co.uk/e/zGdAtaQD4nEqJ9Kj", // Crawl of John
  "b9ab12ec-f878-4f09-abea-3978fac9c1ce": "https://share.tamairnv.co.uk/e/48iJbPQNVDZ262d4", // Alan Car 1
  "f3486c80-d6cb-4027-bac7-d50e5c3272fd": "https://share.tamairnv.co.uk/e/P1DrKSob2zoOPrTh", // Donegal
  "7c257d7b-451e-47b1-977d-12c3f2a59585": "https://share.tamairnv.co.uk/e/JXbmXwC9WjPpW80b" // Phoebe 21st
};

@Component({
  selector: 'app-map-view',
  standalone: true,
  imports: [IconComponent, CommonModule, FormsModule, RouterLink],
  templateUrl: './map.html',
  styleUrl: './map.css'
})
export class MapComponent implements OnInit, AfterViewInit {

  authService = inject(AuthService);
  http = inject(HttpClient);
  router = inject(Router);
  media_data : any[] = []
  currentUser: any;
  public currentEventID: string | null | undefined;
  shareUrl: string | null = null;

  @ViewChild('mapContainer') mapContainer!: ElementRef;
  private map: any;

  constructor(private route: ActivatedRoute, private cdr: ChangeDetectorRef) {}

  ngAfterViewInit(): void {
    }

  ngOnInit() {
    this.currentUser = this.authService.getSession()();

    this.route.paramMap.subscribe(params => {
      this.currentEventID = params.get('id');
      console.log('Loaded event with ID:', this.currentEventID);
      this.shareUrl = (this.currentEventID && SHARE_GALLERIES[this.currentEventID]) || null;
    });
    if (!this.shareUrl) this.get_footage();
  }
  /**
  ngAfterViewInit(): void {
    // Check if the script is ready right now
    if (typeof mapkit !== 'undefined') {
      this.initializeMap();
    } else {
      console.log("loading map")
      // If the script is still downloading, wait a moment and try again
      const interval = setInterval(() => {
        if (typeof mapkit !== 'undefined') {
          this.initializeMap();
          clearInterval(interval);
        }
      }, 100);
    }
  }

  private initializeMap(): void {
    // 1. Initialize MapKit with your token
    mapkit.init({
      authorizationCallback: (done: any) => {
        done('eyJraWQiOiI4UkdKNUJVWjVEIiwidHlwIjoiSldUIiwiYWxnIjoiRVMyNTYifQ.eyJpc3MiOiJNUDlSTVhVWjdNIiwiaWF0IjoxNzgwMDE2NTM4LCJzY29wZSI6Im1hcGtpdF9qcyIsImV4cCI6MTc4MDY0Mjc5OX0.TAVu_CsJU3wS9que6IOyB-C4YSVsoa6umyZR9lgCx1zumYPW2UHx1WfYNjaDeptcQS2wHBqDzjxE0qWaOjRZFw');
      }
    });

    this.map = new mapkit.Map(this.mapContainer.nativeElement, {
      center: new mapkit.Coordinate(37.7749, -122.4194), // San Francisco
      showsMapTypeControl: true
    });
  }
    **/

  private get_footage(): void {
    const data = { event_id: this.currentEventID };

    this.http.post('/api/get-footage', data).subscribe({
      next: (response: any) => {
        if (response.status === "failed") {
          console.log("got footage error");
        } else {
          console.log("footage got ", response.received);

          this.media_data = response.received.map((item: any) => ({
            ...item,
            time_taken: item.time_taken === '0000-00-00 00:00:00' ? null : item.time_taken
          }));

          this.media_data.sort((a, b) => {
            const timeA = a.time_taken ? new Date(a.time_taken).getTime() : 0;
            const timeB = b.time_taken ? new Date(b.time_taken).getTime() : 0;
            return timeA - timeB;
          });

          this.cdr.detectChanges();
        }
      }
    });
  }

  fullImage: string | null = null;

  // Small preview made by the server; the full file only loads when tapped
  thumbUrl(path: string): string {
    const name = path.split('/').pop()!.replace(/\.[^.]+$/, '.jpg');
    return `static/uploads/thumbs/${name}`;
  }

  isVideo(filename: string): boolean {
    // Add other video extensions here if you use things like .webm
    return filename.toLowerCase().endsWith('.mp4') || filename.toLowerCase().endsWith('.MP4');
  }
  downloadAll(): void {
    this.media_data.forEach((file, index) => {
      setTimeout(() => {
        fetch(file.id)
          .then(response => response.blob())
          .then(blob => {
            const blobUrl = URL.createObjectURL(blob);
            const link = document.createElement('a');
            link.href = blobUrl;
            link.download = index.toString();
            link.click();
            URL.revokeObjectURL(blobUrl); // Clean up memory
          });
      }, index * 300); // Slightly longer delay for fetches
    });
  }



}
