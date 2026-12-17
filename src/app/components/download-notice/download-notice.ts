import { ChangeDetectionStrategy, Component, ElementRef, viewChild } from '@angular/core';
import { SITE_LINKS } from '../../site-links';

@Component({
  selector: 'app-download-notice',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './download-notice.html',
  styleUrl: './download-notice.css',
})
export class DownloadNotice {
  protected readonly links = SITE_LINKS;
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');

  /**
   * Abre o aviso no lugar do download direto. Clique com Ctrl, Shift, Meta ou botão do meio segue o link,
   * porque quem abre em outra aba já escolheu o que fazer.
   */
  open(event: MouseEvent): void {
    if (event.button !== 0 || event.ctrlKey || event.shiftKey || event.metaKey || event.altKey) return;
    event.preventDefault();
    this.dialog().nativeElement.showModal();
  }

  protected close(): void {
    this.dialog().nativeElement.close();
  }

  // Clique no fundo escurecido cai no próprio <dialog>, fora da caixa de conteúdo.
  protected closeOnBackdrop(event: MouseEvent): void {
    if (event.target === this.dialog().nativeElement) this.close();
  }
}
