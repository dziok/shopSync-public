import { escapeCopy } from '../templateCopy';

export function keyboardDescriptionNote(value:string) {
    return value?.trim() ? '<span class="ss-keyboard-note">'+escapeCopy(value.trim())+'</span>' : '';
}
