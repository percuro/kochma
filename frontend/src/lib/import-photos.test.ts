import { describe, expect, it } from 'vitest';
import { isSocialUrl, sharedContent } from './import-photos';

describe('what was shared from another app', () => {
  it('tells posts on a platform from pages of a recipe site', () => {
    for (const url of ['https://www.tiktok.com/@a/video/1', 'vm.tiktok.com/ZM1/', 'https://www.instagram.com/reel/Cabc/', 'https://instagram.com/p/C1/']) {
      expect(isSocialUrl(url), url).toBe(true);
    }
    for (const url of ['https://www.chefkoch.de/rezepte/1/x.html', 'https://nottiktok.com/x', 'https://tiktok.com.evil.example/x', 'kein link', '']) {
      expect(isSocialUrl(url), url).toBe(false);
    }
  });

  it('finds the link whether it comes alone or inside a text', () => {
    const shared = (query: string) => sharedContent(new URLSearchParams(query));
    expect(shared('url=https%3A%2F%2Fwww.chefkoch.de%2Frezepte%2F1')).toEqual({ url: 'https://www.chefkoch.de/rezepte/1', text: '' });
    // Most apps put the link into the text
    expect(shared('text=https%3A%2F%2Fvm.tiktok.com%2FZM1%2F')).toEqual({ url: 'https://vm.tiktok.com/ZM1/', text: '' });
    expect(shared('title=Feta-Pasta&text=Schau+mal%3A+https%3A%2F%2Fwww.instagram.com%2Freel%2FC1%2F')).toEqual({
      url: 'https://www.instagram.com/reel/C1/',
      text: 'Feta-Pasta\nSchau mal: https://www.instagram.com/reel/C1/',
    });
    expect(shared('text=200+g+Mehl%0A2+Eier')).toEqual({ url: '', text: '200 g Mehl\n2 Eier' });
    expect(shared('')).toEqual({ url: '', text: '' });
  });
});
