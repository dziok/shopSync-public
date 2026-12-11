export const backlightNames = ['Podświetlenie klawiatury', 'Podświetlana klawiatura', 'Podswietlenie klawiatury'];

export function backlightOn(value: unknown) {
    return ['1', 'true', 'tak', 'yes', 'on', 'podświetlana'].includes(String(value).trim().toLowerCase());
}

export function backlightNote(lang: 'pl' | 'cz' | 'sk', enabled: boolean) {
    const text = {pl:'Klawiatura jest podświetlana.', cz:'Klávesnice je podsvícená.', sk:'Klávesnica je podsvietená.'};
    return enabled ? `<span class="ss-keyboard-backlight"><br>${text[lang]}</span>` : '';
}
