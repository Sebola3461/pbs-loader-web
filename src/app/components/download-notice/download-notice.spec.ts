import { TestBed } from '@angular/core/testing';
import { DownloadNotice } from './download-notice';

// O jsdom não implementa <dialog>.showModal/close (mesmo polyfill do submit.spec).
HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
  this.open = true;
};
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
  this.open = false;
};

function setup() {
  const fixture = TestBed.createComponent(DownloadNotice);
  fixture.detectChanges();
  const el = fixture.nativeElement as HTMLElement;
  const dialog = el.querySelector('dialog') as HTMLDialogElement;
  const click = (init: MouseEventInit = {}) => {
    const event = new MouseEvent('click', { button: 0, cancelable: true, ...init });
    fixture.componentInstance.open(event);
    return event;
  };
  return { el, dialog, click };
}

describe('DownloadNotice', () => {
  it('clique simples abre o aviso no lugar do download', () => {
    const { dialog, click } = setup();
    const event = click();
    expect(event.defaultPrevented).toBe(true);
    expect(dialog.open).toBe(true);
  });

  it.each([{ ctrlKey: true }, { shiftKey: true }, { metaKey: true }, { altKey: true }, { button: 1 }])(
    'clique com %o segue o link sem abrir o aviso',
    (init) => {
      const { dialog, click } = setup();
      const event = click(init);
      expect(event.defaultPrevented).toBe(false);
      expect(dialog.open).toBe(false);
    },
  );

  it('avisa que é projeto de fãs sem ligação com a MEP e leva ao download e aos grupos', () => {
    const { el } = setup();
    expect(el.querySelector('#download-notice-text')?.textContent).toContain(
      'Não tem qualquer ligação ou afiliação com a MEP',
    );
    const links = [...el.querySelectorAll('dialog a')].map((a) => [a.textContent?.trim(), a.getAttribute('href')]);
    expect(links).toEqual([
      ['Baixar o PBSLoader', '/api/loader/download'],
      ['Discord', 'https://discord.gg/ZwFQaFtxYv'],
      ['Facebook', 'https://web.facebook.com/groups/1424036196559314'],
    ]);
  });

  it('Cancelar e o próprio download fecham o aviso', () => {
    const { el, dialog, click } = setup();
    click();
    (el.querySelector('.notice-actions button') as HTMLButtonElement).click();
    expect(dialog.open).toBe(false);

    click();
    const download = el.querySelector('.notice-actions a') as HTMLAnchorElement;
    download.addEventListener('click', (e) => e.preventDefault()); // o jsdom não navega
    download.click();
    expect(dialog.open).toBe(false);
  });

  it('clique no fundo fecha; clique dentro da caixa não', () => {
    const { el, dialog, click } = setup();
    click();
    (el.querySelector('.notice-text') as HTMLElement).click();
    expect(dialog.open).toBe(true);
    dialog.click();
    expect(dialog.open).toBe(false);
  });
});
