// H27: detects a Bash command that runs `sed` with in-place editing, in any form: `-i`, `-i.bak`, `-i ''`,
// `--in-place[=SUF]`, or `i` inside a short-option cluster (`-Ei`, `-ni`). Quoted text is an argument, not a call:
// `git commit -m "never sed -i"` and `grep -n "sed -i" f` are allowed. No imports, so it can be unit-tested without
// loading the guard (whose denies append to the failure log).

/**
 * Splits a command into simple commands, each a list of words as the program will see them (quotes removed).
 * Commands end at `&&`, `||`, `;`, `|`, `&`, newlines and unquoted `(`, `)`, `$(` or backticks (subshells and
 * command substitution), never inside quotes.
 */
function simpleCommands(cmd) {
  const out = []
  let words = []
  let word = ''
  let inWord = false
  let quote = null
  const endWord = () => {
    if (inWord) words.push(word)
    word = ''
    inWord = false
  }
  const endCommand = () => {
    endWord()
    if (words.length) out.push(words)
    words = []
  }
  for (let i = 0; i < cmd.length; i++) {
    const c = cmd[i]
    if (quote) {
      if (c === quote) quote = null
      else if (c === '\\' && quote === '"' && i + 1 < cmd.length) word += cmd[++i]
      else word += c
    } else if (c === "'" || c === '"') {
      quote = c
      inWord = true
    } else if (c === '\\') {
      if (i + 1 < cmd.length && cmd[i + 1] !== '\n') word += cmd[i + 1]
      i++
      inWord = true
    } else if (c === ' ' || c === '\t') {
      endWord()
    } else if (';|&\n()`'.includes(c)) {
      // `2>&1` and `&>` are redirects, not separators.
      if (c === '&' && (cmd[i - 1] === '>' || cmd[i + 1] === '>')) {
        word += c
        inWord = true
      } else endCommand()
    } else if (c === '$' && cmd[i + 1] === '(') {
      endCommand()
      i++
    } else {
      word += c
      inWord = true
    }
  }
  endCommand()
  return out
}

const WRAPPERS = /^(command|env|exec|nice|nohup|sudo|time|timeout|xargs)$/
const isSed = (w) => w !== undefined && w.split('/').pop() === 'sed'

/**
 * True when these words, one simple command, run sed in place. sed counts as run when it is the command word (after
 * variable assignments), the first `sed` word after a wrapper such as `xargs -0`, `sudo -u x` or `timeout 5` (whose
 * own options vary too much to parse), or follows `find`'s `-exec`, `-execdir`, `-ok` or `-okdir`.
 */
function runsSedInPlace(words) {
  let k = 0
  while (k < words.length && /^[A-Za-z_][A-Za-z0-9_]*=/.test(words[k])) k++
  if (k >= words.length) return false
  if (isSed(words[k])) return sedArgsInPlace(words, k + 1)
  // A shell given a command string (`bash -c "sed -i …"`, `eval "…"`) runs that string: check it as a command.
  const cmdWord = words[k].split('/').pop()
  if (cmdWord === 'eval') return sedInPlace(words.slice(k + 1).join(' '))
  if (/^(ba|z|da|k)?sh$/.test(cmdWord)) {
    const c = words.findIndex((w, j) => j > k && /^-[a-z]*c[a-z]*$/.test(w))
    if (c !== -1 && c + 1 < words.length && sedInPlace(words[c + 1])) return true
  }
  if (WRAPPERS.test(words[k].split('/').pop())) {
    const s = words.findIndex((w, j) => j > k && isSed(w))
    if (s !== -1) return sedArgsInPlace(words, s + 1)
  }
  for (let j = k + 1; j < words.length; j++) {
    if (/^-(exec|execdir|ok|okdir)$/.test(words[j - 1]) && isSed(words[j])) {
      if (sedArgsInPlace(words, j + 1, ';')) return true
    }
  }
  return false
}

/** True when sed's arguments, from index `start` (up to a `;` or `+` that ends a find -exec), ask for in-place editing. */
function sedArgsInPlace(words, start, stop) {
  for (let j = start; j < words.length; j++) {
    if (stop && (words[j] === ';' || words[j] === '+')) return false
    const w = words[j]
    if (w === '--') return false
    // GNU getopt accepts any unambiguous prefix: `--i`, `--in-pl`, `--in-place=.bak` (no other sed long option starts with `i`).
    const long = w.split('=')[0]
    if (long.length >= 3 && '--in-place'.startsWith(long)) return true
    if (w.startsWith('--')) {
      // `--expression SCRIPT` / `--file FILE` take the next word.
      if (w === '--expression' || w === '--file' || w === '--line-length') j++
      continue
    }
    if (w.startsWith('-') && w.length > 1) {
      // A short-option cluster: `i` is in-place; `e`, `f` and `l` take an argument (attached or the next word).
      for (let n = 1; n < w.length; n++) {
        const o = w[n]
        if (o === 'i') return true
        if (o === 'e' || o === 'f' || o === 'l') {
          if (n === w.length - 1) j++
          break
        }
      }
    }
  }
  return false
}

/** True when any simple command in `cmd` runs sed with in-place editing. */
export function sedInPlace(cmd) {
  return simpleCommands(String(cmd ?? '')).some(runsSedInPlace)
}
