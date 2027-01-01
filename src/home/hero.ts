/** The first screen: what it does, and the question form. */
export const HERO_HTML = `<div class="hero">
<h1>Know who you are signing with.</h1>
<p>Checks a company in the public register, and its name on the US, UN and EU sanctions lists.</p>
</div>
<div class="tool" id="check">
<div class="switch" role="group" aria-label="What do you want to check?" hidden><button type="button" data-pick="partner" aria-pressed="true">Company</button><button type="button" data-pick="person" aria-pressed="false">Person, ship or wallet</button></div>
<form class="ask" id="partner" action="/check" method="get" aria-label="Check a company">
<div class="fields">
<div class="field"><label for="company">Company name, LEI or register number</label><input id="company" name="company" required maxlength="300" dir="auto" autocomplete="off" autocapitalize="words" spellcheck="false" aria-describedby="partner-fault"></div>
<div class="field"><label for="country">Country <i>(if known)</i></label><input id="country" name="country" maxlength="100" dir="auto" autocomplete="off" spellcheck="false" aria-describedby="partner-fault"></div>
<button class="go">Check company</button>
</div>
<p class="fault" id="partner-fault" role="alert"></p>
</form>
<form class="ask" id="person" action="/sanctions" method="get" aria-label="Screen a person, ship or wallet">
<div class="fields">
<div class="field"><label for="name">Name, IMO number or wallet address</label><input id="name" name="name" required maxlength="300" dir="auto" autocomplete="off" spellcheck="false" aria-describedby="person-fault"></div>
<div class="field"><label for="person-country">Country <i>(if known)</i></label><input id="person-country" name="country" maxlength="100" dir="auto" autocomplete="off" spellcheck="false" aria-describedby="person-fault"></div>
<div class="field"><label for="birth_year">Birth year</label><input id="birth_year" name="birth_year" maxlength="20" inputmode="numeric" autocomplete="off" aria-describedby="person-fault"></div>
<button class="go">Screen name</button>
</div>
<p class="fault" id="person-fault" role="alert"></p>
</form>
<div class="tries" role="group" aria-labelledby="tries">
<span id="tries">Examples:</span>
<button type="button" data-form="partner" data-company="Nokia Oyj" data-country="Finland">Nokia Oyj, Finland</button>
<button type="button" data-form="partner" data-company="Nokia Oyj" data-country="Sweden">Nokia Oyj, Sweden</button>
<button type="button" data-form="partner" data-company="Sberbank" data-country="Russia">Sberbank, Russia</button>
<button type="button" data-form="person" data-name="\u0628\u0634\u0627\u0631 \u0627\u0644\u0623\u0633\u062f"><bdi lang="ar">\u0628\u0634\u0627\u0631 \u0627\u0644\u0623\u0633\u062f</bdi></button>
</div>
<p id="status" role="status" aria-live="polite"></p>
</div>`;
