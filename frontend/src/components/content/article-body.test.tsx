import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ArticleBody } from './article-body';

describe('ArticleBody (safe Markdown subset)', () => {
  it('renders headings, lists, bold and safe links', () => {
    render(<ArticleBody body={'# Core vaccines\n\n- Distemper\n- Parvovirus\n\n1. First\n2. Second\n\nSee **WSAVA** [guidelines](https://wsava.org/x) and [help](/help).'} />);
    expect(screen.getByRole('heading', { name: 'Core vaccines' })).toBeTruthy();
    expect(screen.getAllByRole('listitem')).toHaveLength(4);
    expect(screen.getByText('WSAVA').tagName).toBe('STRONG');
    const ext = screen.getByRole('link', { name: 'guidelines' });
    expect(ext.getAttribute('href')).toBe('https://wsava.org/x');
    expect(ext.getAttribute('rel')).toContain('noopener');
    expect(screen.getByRole('link', { name: 'help' }).getAttribute('target')).toBeNull();
  });

  it('never renders raw HTML or script-capable links', () => {
    const { container } = render(<ArticleBody body={'<script>alert(1)</script> <img src=x onerror=alert(1)>\n\n[click](javascript:alert(1)) [data](data:text/html,x)'} />);
    expect(container.querySelector('script')).toBeNull();
    expect(container.querySelector('img')).toBeNull();
    expect(container.querySelectorAll('a')).toHaveLength(0);
    expect(container.textContent).toContain('<script>alert(1)</script>');
  });
});
