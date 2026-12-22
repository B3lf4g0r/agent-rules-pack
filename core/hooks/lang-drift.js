// Shared language-drift detector, used by stop-check.js (end of turn) and lang-gate.js (before every tool, so a
// progress line between tool calls is caught too). Every list uses letter lookarounds with the `u` flag (`\b` without
// it does not count accented letters as letters, so "está" never matched), other scripts (Greek, Cyrillic) are
// counted, and French, Italian and Portuguese have short lists of words Romanian does not have.
'use strict';

// A Romanian user message: diacritics or frequent short Romanian words, with and without diacritics (users often
// type without them). Not "de", "la", "a", "o", "e": they are Spanish / English / Italian words too.
const RO_USER = /[ăâîșțşţ]|\b(și|si|să|sa|că|ca|nu|este|ce|pentru|asta|acum|care|hai|da|sau|mai|cum|daca|dacă|iar|aici|poti|poți|vezi|dupa|după|inca|încă|cat|cât|fara|fără|trebuie|merge|facem|treci|trecem|continua|continuă|bine|deja|ok)\b/i;

// Stored as user messages, but not the user's words: command echoes, "!" commands and their output, background-task
// notices, interrupts, reminders.
const NOT_TYPED = /^\s*(?:<(?:command-|local-command|system-reminder|bash-(?:input|stdout|stderr)>|task-notification)|\[Request interrupted)/;

// whole words only: a letter may not stand right before or after (works for accented letters, unlike `\b`)
const words = list => new RegExp(`(?<![\\p{L}])(${list})(?![\\p{L}])`, 'giu');

// Spanish words that are not Romanian words (no "el", "las", "la", "de", "en", "un", "con": they exist in Romanian).
const ES = words('también|ahora|primero|escribo|usando|están|está|estoy|pero|porque|cuando|entonces|nuestro|después|aserciones|archivo|hacer|tengo|puedo|los|del|como|mientras|corro|reviso|limpios|limpio|pasan|cambio|toca|segundo|plano|aquí|esto|eso|muy|hay|voy|vamos|necesito|ejecuto|ejecutar|compruebo|pruebas|todos|todas|sigue|siguiente|luego|bien|hecho|listo|ya');
// A lone "y" between words (Spanish "and"); Romanian never writes it alone.
const ES_Y = /(^|\s)y(\s|$)/gim;
// not "mit": a Romanian word too ("myth")
const DE = words('nicht|und|ich|wird|werden|diese|auch|jetzt|oder|kann|muss|sind|der|die|das|ist|für|über|noch|bleibt');
// French, Italian, Portuguese: only words Romanian does not have (no "des", "pas", "la", "de", "e", "come").
const FR = words('avec|nous|vous|dans|leur|très|être|c\'est|aussi|maintenant|cette|sont|mais');
const IT = words('della|sono|perché|anche|questo|questa|quindi|però|molto|adesso|allora|essere');
const PT = words('não|também|então|você|isso|agora|muito|fazer|já|são');
// Romanian function words, counted against EN
const RO_WORDS = words('și|si|să|că|nu|este|sunt|pentru|care|am|ai|e|cu|din|pe|la|în|un|o|de|ce|mai|dar|sau|dacă|daca|fără|după|acum|iar|al|ale|lui|îl|le|se|ca');
// English function words: words a Romanian sentence never uses; technical terms a Romanian reply borrows (deploy,
// build, link, screen) are not in the list. Threshold 4.
const EN = words('the|and|is|are|was|were|with|that|this|which|it\'s|i\'m|i\'ll|you|your|would|should|have|has|not|but|from|into|only|there|their|what|when|then|because|now|one|of|to|it|be|been|on|or|if|so|by|as|at|its|they|we|our|can|will|also|stays|shows|gives|keeps');
// Letters of other scripts.
const GREEK = /\p{Script=Greek}/gu;
const CYRILLIC = /\p{Script=Cyrillic}/gu;

// Code, inline code and quoted text are not prose.
function prose(text) {
    return String(text || '')
        .replace(/```[\s\S]*?```/g, ' ')
        .replace(/`[^`]*`/g, ' ')
        .replace(/"[^"\n]*"/g, ' ')
        .replace(/„[^”\n]*”/g, ' ');
}

const count = (p, rx) => (p.match(rx) || []).length;

/** null when the text reads as Romanian (or is too short to tell), else the language it drifted into. */
function drift(text) {
    const p = prose(text);
    // a lone Greek letter (Δ, π, µ) in a formula is not a sentence: 8 letters at least
    if (count(p, GREEK) >= 8) return 'Greek';
    if (count(p, CYRILLIC) >= 8) return 'Cyrillic';
    const es = count(p, ES) + count(p, ES_Y);
    if (es >= 2) return 'Spanish';
    if (count(p, DE) >= 2) return 'German';
    if (count(p, FR) >= 2) return 'French';
    if (count(p, IT) >= 2) return 'Italian';
    if (count(p, PT) >= 2) return 'Portuguese';
    // a long Romanian reply quoting English terms / headings can reach 4 too: English only when its words also
    // outnumber the Romanian ones
    const en = count(p, EN);
    if (en >= 4 && en > count(p, RO_WORDS)) return 'English';
    return null;
}

/** The latest message the user typed (not a tool result, not a command echo), from the transcript entries. */
function lastUserText(entries) {
    for (let i = entries.length - 1; i >= 0; i--) {
        const o = entries[i];
        if (!o || o.type !== 'user' || o.isMeta) continue;
        const c = o.message && o.message.content;
        let t = null;
        if (typeof c === 'string') t = c;
        else if (Array.isArray(c) && !c.some(b => b.type === 'tool_result')) t = c.filter(b => b.type === 'text').map(b => b.text).join('\n');
        if (t !== null && !/^\s*<(command-|local-command|system-reminder)/.test(t)) return { index: i, text: t };
    }
    return { index: -1, text: '' };
}

/** The user writes Romanian: one of the last 5 typed messages reads as Romanian (a paste of code or JSON has no words). */
function userWritesRomanian(entries) {
    let seen = 0;
    for (let i = entries.length - 1; i >= 0 && seen < 5; i--) {
        const o = entries[i];
        if (!o || o.type !== 'user' || o.isMeta) continue;
        const c = o.message && o.message.content;
        let t = null;
        if (typeof c === 'string') t = c;
        else if (Array.isArray(c) && !c.some(b => b.type === 'tool_result')) t = c.filter(b => b.type === 'text').map(b => b.text).join('\n');
        if (t === null || NOT_TYPED.test(t)) continue;
        seen++;
        if (RO_USER.test(t.replace(/<pasted_content[\s\S]*?<\/pasted_content[^>]*>/g, ' '))) return true;
    }
    return false;
}

function readTranscript(path) {
    const fs = require('fs');
    try {
        return fs.readFileSync(String(path || ''), 'utf8').trim().split('\n')
            .map(l => { try { return JSON.parse(l); } catch (e) { return null; } }).filter(Boolean);
    } catch (e) { return []; }
}

module.exports = { RO_USER, NOT_TYPED, drift, prose, lastUserText, userWritesRomanian, readTranscript };
