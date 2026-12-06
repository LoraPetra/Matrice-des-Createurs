/* ==========================================================================
   LA MATRICE DES CRÉATEURS — MOTEUR UNIVERSEL AUDIO, SOUS-TITRES, TTS & STT
   Compatible : Android, iPhone/iPad (Safari WebKit), Mac, PC Asus/Windows & API LMDC
   ========================================================================== */
(function () {
    "use strict";

    var vitesses = [0.7, 0.8, 0.9, 1, 1.15, 1.3];
    var indexVitesse = 3; /* 1x par défaut */
    var vitesseBasePiste = 1;
    var volumeCourant = 1;
    var soustitresActifs = true;
    var estMuet = false;
    var lectureActive = false;
    var enPause = false;
    var soustitresSuspendus = false;

    var lecteurActif = null;
    var lecteurRelaisSafari = null;
    var safariDeverrouille = false;
    var listeSources = [];
    var dureesSources = [];
    var indexPiste = 0;

    var phrasesCourantes = [];
    var seuilsPhrases = [];
    var texteCourant = "";
    var callbacks = {};
    var jetonSession = 0;
    var chronoMessage = null;
    var reconnaissanceActive = null;

    var barreHaut = null;
    var barreBas = null;
    var zoneSoustitres = null;
    var bandeau = null;
    var btnReculer = null;
    var btnPause = null;
    var btnStop = null;
    var btnAvancer = null;
    var btnMoins = null;
    var btnVitesse = null;
    var btnPlus = null;
    var btnSoustitres = null;
    var btnMuet = null;

    /* Déverrouille un canal audio dès le 1er geste (requis sur iPhone/iPad pour VoixNEO.2/3/4) */
    function deverrouillerAudioSafari() {
        if (safariDeverrouille) return;
        safariDeverrouille = true;
        try {
            if (!lecteurRelaisSafari) {
                lecteurRelaisSafari = new Audio();
                lecteurRelaisSafari.preload = "auto";
            }
            lecteurRelaisSafari.muted = true;
            lecteurRelaisSafari.src = "data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA";
            var p = lecteurRelaisSafari.play();
            if (p && typeof p.then === "function") {
                p.then(function () {
                    lecteurRelaisSafari.pause();
                    lecteurRelaisSafari.muted = estMuet;
                }).catch(function () {
                    lecteurRelaisSafari.muted = estMuet;
                });
            } else {
                lecteurRelaisSafari.pause();
                lecteurRelaisSafari.muted = estMuet;
            }
        } catch (e) {}
    }

    ["click", "change", "touchend", "keydown"].forEach(function (evt) {
        document.addEventListener(evt, deverrouillerAudioSafari, { capture: true, passive: true });
    });

    function creerBouton(texte, labelAria, classeExtra) {
        var b = document.createElement("button");
        b.type = "button";
        b.className = "lmdc-btn-audio" + (classeExtra ? " " + classeExtra : "");
        b.textContent = texte;
        b.setAttribute("aria-label", labelAria);
        return b;
    }

    function initialiserCoque() {
        barreHaut = document.getElementById("lmdc-barre-haut");
        barreBas = document.getElementById("lmdc-barre-bas");
        zoneSoustitres = document.getElementById("lmdc-zone-soustitres");

        if (!barreHaut && document.body) {
            barreHaut = document.createElement("header");
            barreHaut.id = "lmdc-barre-haut";
            document.body.insertBefore(barreHaut, document.body.firstChild);
        }
        if (!barreBas && document.body) {
            barreBas = document.createElement("footer");
            barreBas.id = "lmdc-barre-bas";
            barreBas.setAttribute("aria-live", "polite");
            zoneSoustitres = document.createElement("div");
            zoneSoustitres.id = "lmdc-zone-soustitres";
            barreBas.appendChild(zoneSoustitres);
            document.body.appendChild(barreBas);
        }
    }

    var detecteurRTL = /[\u0591-\u07FF\u08A0-\u08FF\uFB1D-\uFDFD\uFE70-\uFEFC]/;
    function actualiserBarreBas() {
        initialiserCoque();
        if (!barreBas || !zoneSoustitres) return;
        var doitOuvrir = soustitresActifs && !soustitresSuspendus && lectureActive && texteCourant !== "";
        if (doitOuvrir) {
            zoneSoustitres.setAttribute("dir", detecteurRTL.test(texteCourant) ? "rtl" : "ltr");
            zoneSoustitres.textContent = texteCourant;
            barreBas.classList.add("ouverte");
            if (document.body) document.body.classList.add("lmdc-soustitres-ouverts");
        } else {
            zoneSoustitres.removeAttribute("dir");
            zoneSoustitres.textContent = "";
            barreBas.classList.remove("ouverte");
            if (document.body) document.body.classList.remove("lmdc-soustitres-ouverts");
        }
    }

    function appliquerParametresSurPiste(audio) {
        if (!audio) return;
        try { audio.muted = estMuet; } catch (e) {}
        try { audio.volume = volumeCourant; } catch (e) {}
        try { audio.playbackRate = +(vitesseBasePiste * vitesses[indexVitesse]).toFixed(2); } catch (e) {}
    }

    function actualiserAffichageVitesse() {
        if (!btnVitesse || !btnMoins || !btnPlus) return;
        var v = vitesses[indexVitesse];
        btnVitesse.textContent = v + "x";
        btnMoins.disabled = (indexVitesse <= 0);
        btnPlus.disabled = (indexVitesse >= vitesses.length - 1);
        appliquerParametresSurPiste(lecteurActif);
    }

    function calculerSeuilsPhrases(phrases) {
        var n = phrases.length;
        if (n === 0) return [];
        var poids = [];
        var totalPoids = 0;
        for (var i = 0; i < n; i++) {
            var p = Math.max((phrases[i] || "").length, 18);
            poids.push(p);
            totalPoids += p;
        }
        var seuils = [];
        var cumul = 0;
        for (var j = 0; j < n; j++) {
            seuils.push(cumul / totalPoids);
            cumul += poids[j];
        }
        return seuils;
    }

    function calculerRatioGlobal() {
        if (!lecteurActif) return 0;

        if (listeSources.length <= 1) {
            if (!lecteurActif.duration || isNaN(lecteurActif.duration)) return 0;
            return Math.min(1, Math.max(0, lecteurActif.currentTime / lecteurActif.duration));
        }

        if (lecteurActif.duration && !isNaN(lecteurActif.duration) && lecteurActif.duration > 0) {
            dureesSources[indexPiste] = lecteurActif.duration;
        }

        var sommeConnue = 0;
        var nbConnues = 0;
        for (var i = 0; i < listeSources.length; i++) {
            if (dureesSources[i] && dureesSources[i] > 0) {
                sommeConnue += dureesSources[i];
                nbConnues++;
            }
        }
        var estimation = nbConnues > 0 ? (sommeConnue / nbConnues) : 10;
        var dureeTotale = 0;
        var tempsCumule = 0;

        for (var k = 0; k < listeSources.length; k++) {
            var dk = (dureesSources[k] && dureesSources[k] > 0) ? dureesSources[k] : estimation;
            dureeTotale += dk;
            if (k < indexPiste) {
                tempsCumule += dk;
            } else if (k === indexPiste) {
                tempsCumule += (lecteurActif.currentTime || 0);
            }
        }
        if (dureeTotale <= 0) return 0;
        return Math.min(1, Math.max(0, tempsCumule / dureeTotale));
    }

    function mettreAJourSoustitres() {
        if (!lectureActive || phrasesCourantes.length === 0) return;
        var ratio = calculerRatioGlobal();
        var idx = 0;
        for (var i = 0; i < seuilsPhrases.length; i++) {
            if (ratio >= seuilsPhrases[i]) {
                idx = i;
            }
        }
        var nouveauTexte = phrasesCourantes[idx] || "";
        if (nouveauTexte !== texteCourant) {
            texteCourant = nouveauTexte;
            actualiserBarreBas();
        }
    }

    function nettoyerPistesActuelles() {
        jetonSession++;
        if (chronoMessage) {
            clearTimeout(chronoMessage);
            chronoMessage = null;
        }
        if (window.speechSynthesis) {
            try { window.speechSynthesis.cancel(); } catch (e) {}
        }
        if (lecteurActif) {
            try {
                lecteurActif.ontimeupdate = null;
                lecteurActif.onended = null;
                lecteurActif.pause();
                lecteurActif.currentTime = 0;
            } catch (e) {}
        }
        lecteurActif = null;
        listeSources = [];
        dureesSources = [];
        indexPiste = 0;
        lectureActive = false;
        enPause = false;
        soustitresSuspendus = false;
        texteCourant = "";
    }

    function chargerSourceMulti(idx, partirDeLaFin, resteSecondes, monJeton) {
        if (!lecteurActif || idx < 0 || idx >= listeSources.length) return;
        indexPiste = idx;
        lecteurActif.src = listeSources[idx];
        lecteurActif.load();
        appliquerParametresSurPiste(lecteurActif);

        if (partirDeLaFin) {
            lecteurActif.addEventListener("loadedmetadata", function () {
                if (monJeton !== jetonSession) return;
                if (lecteurActif.duration && !isNaN(lecteurActif.duration)) {
                    dureesSources[idx] = lecteurActif.duration;
                    try {
                        lecteurActif.currentTime = Math.max(0, lecteurActif.duration - (resteSecondes || 5));
                    } catch (e) {}
                }
                mettreAJourSoustitres();
            }, { once: true });
        }

        if (!enPause && lectureActive) {
            lecteurActif.play().catch(function () {
                if (btnPause) btnPause.textContent = "Lire";
                enPause = true;
            });
        }
    }

    function creerBandeau() {
        if (bandeau) return;
        initialiserCoque();
        if (!barreHaut) return;

        bandeau = document.createElement("div");
        bandeau.id = "lmdc-bandeau-audio";
        bandeau.setAttribute("role", "region");
        bandeau.setAttribute("aria-label", "Commandes de la voix et des sous-titres");

        btnReculer = creerBouton("<<", "Reculer la voix et les sous-titres de 5 secondes");
        btnPause = creerBouton("Pause", "Mettre la voix et les sous-titres en pause ou reprendre");
        btnStop = creerBouton("Stop", "Arrêter la voix", "lmdc-btn-stop");
        btnAvancer = creerBouton(">>", "Avancer la voix et les sous-titres de 5 secondes");
        btnMoins = creerBouton("-", "Ralentir la voix et les sous-titres", "lmdc-btn-vitesse-pas");
        btnVitesse = creerBouton("1x", "Vitesse actuelle (cliquer pour revenir à 1x)", "lmdc-btn-vitesse-valeur");
        btnPlus = creerBouton("+", "Accélérer la voix et les sous-titres", "lmdc-btn-vitesse-pas");
        btnSoustitres = creerBouton("CC", "Afficher ou masquer la bande des sous-titres");
        btnSoustitres.setAttribute("aria-pressed", "true");
        btnMuet = creerBouton("Son", "Couper ou rétablir le son");
        btnMuet.setAttribute("aria-pressed", "true");

        btnReculer.addEventListener("click", function () {
            if (!lecteurActif) return;
            if (lecteurActif.currentTime >= 5) {
                lecteurActif.currentTime -= 5;
            } else if (listeSources.length > 1 && indexPiste > 0) {
                var reste = 5 - (lecteurActif.currentTime || 0);
                chargerSourceMulti(indexPiste - 1, true, reste, jetonSession);
            } else {
                try { lecteurActif.currentTime = 0; } catch (e) {}
            }
            mettreAJourSoustitres();
        });

        btnAvancer.addEventListener("click", function () {
            if (!lecteurActif) return;
            if (lecteurActif.duration && (lecteurActif.currentTime + 5 < lecteurActif.duration)) {
                lecteurActif.currentTime += 5;
            } else if (listeSources.length > 1 && indexPiste + 1 < listeSources.length) {
                chargerSourceMulti(indexPiste + 1, false, 0, jetonSession);
            } else if (lecteurActif.duration) {
                try { lecteurActif.currentTime = Math.max(0, lecteurActif.duration - 0.2); } catch (e) {}
            }
            mettreAJourSoustitres();
        });

        btnPause.addEventListener("click", function () {
            if (!lecteurActif) return;
            if (!lectureActive) {
                enPause = false;
                lectureActive = true;
                soustitresSuspendus = false;
                texteCourant = phrasesCourantes[0] || "";
                actualiserBarreBas();
                if (listeSources.length > 1) {
                    chargerSourceMulti(0, false, 0, jetonSession);
                } else {
                    appliquerParametresSurPiste(lecteurActif);
                    try { lecteurActif.currentTime = 0; } catch (e) {}
                    lecteurActif.play().catch(function () {});
                }
                btnPause.textContent = "Pause";
                if (typeof callbacks.onResume === "function") callbacks.onResume();
                return;
            }
            if (!enPause) {
                enPause = true;
                lecteurActif.pause();
                btnPause.textContent = "Lire";
                if (typeof callbacks.onPause === "function") callbacks.onPause();
            } else {
                enPause = false;
                appliquerParametresSurPiste(lecteurActif);
                lecteurActif.play().catch(function () {});
                btnPause.textContent = "Pause";
                if (typeof callbacks.onResume === "function") callbacks.onResume();
            }
        });

        btnStop.addEventListener("click", function () {
            if (window.speechSynthesis) {
                try { window.speechSynthesis.cancel(); } catch (e) {}
            }
            if (lecteurActif) {
                try {
                    lecteurActif.pause();
                    lecteurActif.currentTime = 0;
                } catch (e) {}
            }
            indexPiste = 0;
            lectureActive = false;
            enPause = true;
            texteCourant = "";
            actualiserBarreBas();
            btnPause.textContent = "Lire";
            if (typeof callbacks.onStop === "function") callbacks.onStop();
        });

        btnMoins.addEventListener("click", function () {
            if (indexVitesse > 0) {
                indexVitesse--;
                actualiserAffichageVitesse();
            }
        });

        btnVitesse.addEventListener("click", function () {
            indexVitesse = 3; /* Retour direct à 1x */
            actualiserAffichageVitesse();
        });

        btnPlus.addEventListener("click", function () {
            if (indexVitesse < vitesses.length - 1) {
                indexVitesse++;
                actualiserAffichageVitesse();
            }
        });

        btnSoustitres.addEventListener("click", function () {
            soustitresActifs = !soustitresActifs;
            btnSoustitres.setAttribute("aria-pressed", soustitresActifs ? "true" : "false");
            btnSoustitres.classList.toggle("lmdc-btn-inactif", !soustitresActifs);
            actualiserBarreBas();
        });

        btnMuet.addEventListener("click", function () {
            estMuet = !estMuet;
            if (lecteurActif) {
                try { lecteurActif.muted = estMuet; } catch (e) {}
            }
            btnMuet.textContent = estMuet ? "Muet" : "Son";
            btnMuet.setAttribute("aria-pressed", estMuet ? "false" : "true");
            btnMuet.classList.toggle("lmdc-btn-inactif", estMuet);
        });

        bandeau.appendChild(btnReculer);
        bandeau.appendChild(btnPause);
        bandeau.appendChild(btnStop);
        bandeau.appendChild(btnAvancer);
        bandeau.appendChild(btnMoins);
        bandeau.appendChild(btnVitesse);
        bandeau.appendChild(btnPlus);
        bandeau.appendChild(btnSoustitres);
        bandeau.appendChild(btnMuet);

        barreHaut.appendChild(bandeau);
        actualiserAffichageVitesse();
    }

    function demarrer(options) {
        if (!options) return;
        creerBandeau();
        nettoyerPistesActuelles();

        var monJeton = ++jetonSession;
        callbacks = {
            onPause: options.onPause || null,
            onResume: options.onResume || null,
            onStop: options.onStop || null,
            onEnded: options.onEnded || null
        };

        vitesseBasePiste = options.vitesseBase || 1;
        volumeCourant = (options.volume !== undefined) ? options.volume : 1;
        phrasesCourantes = Array.isArray(options.phrases) ? options.phrases.slice() : [];
        seuilsPhrases = calculerSeuilsPhrases(phrasesCourantes);

        if (Array.isArray(options.sources) && options.sources.length > 0) {
            listeSources = options.sources.slice();
            dureesSources = new Array(listeSources.length);
            listeSources.forEach(function (src, i) {
                var sonde = new Audio();
                sonde.preload = "metadata";
                sonde.src = src;
                sonde.addEventListener("loadedmetadata", function () {
                    if (sonde.duration && !isNaN(sonde.duration)) {
                        dureesSources[i] = sonde.duration;
                    }
                }, { once: true });
            });
            if (!lecteurRelaisSafari) {
                lecteurRelaisSafari = new Audio();
            }
            lecteurActif = lecteurRelaisSafari;
            lecteurActif.src = listeSources[0];
            lecteurActif.load();
        } else if (options.audioElement) {
            listeSources = [];
            lecteurActif = options.audioElement;
            try { lecteurActif.currentTime = 0; } catch (e) {}
        } else if (options.src) {
            listeSources = [options.src];
            if (!lecteurRelaisSafari) {
                lecteurRelaisSafari = new Audio();
            }
            lecteurActif = lecteurRelaisSafari;
            lecteurActif.src = options.src;
            lecteurActif.load();
        }

        if (!lecteurActif) return;

        indexPiste = 0;
        lectureActive = true;
        enPause = false;
        soustitresSuspendus = false;
        texteCourant = phrasesCourantes[0] || "";

        appliquerParametresSurPiste(lecteurActif);

        lecteurActif.ontimeupdate = function () {
            if (monJeton !== jetonSession) return;
            mettreAJourSoustitres();
        };

        lecteurActif.onended = function () {
            if (monJeton !== jetonSession) return;
            if (listeSources.length > 1 && indexPiste + 1 < listeSources.length) {
                chargerSourceMulti(indexPiste + 1, false, 0, monJeton);
            } else {
                lectureActive = false;
                enPause = false;
                texteCourant = "";
                actualiserBarreBas();
                if (btnPause) btnPause.textContent = "Lire";
                if (typeof callbacks.onEnded === "function") {
                    callbacks.onEnded();
                }
            }
        };

        if (bandeau) bandeau.classList.add("lmdc-bandeau-visible");
        if (btnPause) btnPause.textContent = "Pause";
        actualiserBarreBas();

        lecteurActif.play().catch(function () {
            if (btnPause) btnPause.textContent = "Lire";
            enPause = true;
        });
    }

    /* Passerelle Text-to-Speech (synthèse vocale prête pour l'API LMDC) */
    function parlerTexte(texte, options) {
        creerBandeau();
        nettoyerPistesActuelles();
        if (bandeau) bandeau.classList.add("lmdc-bandeau-visible");
        if (!texte) return;

        var opts = options || {};
        lectureActive = true;
        soustitresSuspendus = false;
        texteCourant = texte;
        actualiserBarreBas();

        if (!window.speechSynthesis || typeof window.SpeechSynthesisUtterance === "undefined" || estMuet) {
            chronoMessage = setTimeout(function () {
                lectureActive = false;
                texteCourant = "";
                actualiserBarreBas();
                if (typeof opts.onEnded === "function") opts.onEnded();
            }, Math.max(2500, texte.length * 60));
            return;
        }

        var enonce = new window.SpeechSynthesisUtterance(texte);
        enonce.lang = opts.langue || "fr-FR";
        enonce.rate = vitesses[indexVitesse];
        enonce.onend = function () {
            lectureActive = false;
            texteCourant = "";
            actualiserBarreBas();
            if (typeof opts.onEnded === "function") opts.onEnded();
        };
        window.speechSynthesis.speak(enonce);
    }

    /* Passerelle Speech-to-Text (dictée vocale au micro prête pour l'API LMDC) */
    function ecouterDictee(options) {
        var opts = options || {};
        var Reconnaissance = window.SpeechRecognition || window.webkitSpeechRecognition;
        if (!Reconnaissance) {
            if (typeof opts.onErreur === "function") opts.onErreur("dictee-non-supportee");
            return null;
        }
        arreterDictee();
        reconnaissanceActive = new Reconnaissance();
        reconnaissanceActive.lang = opts.langue || "fr-FR";
        reconnaissanceActive.interimResults = !!opts.resultatsIntermediaires;
        reconnaissanceActive.continuous = !!opts.continu;

        reconnaissanceActive.onresult = function (e) {
            var transcription = "";
            for (var i = e.resultIndex; i < e.results.length; i++) {
                transcription += e.results[i][0].transcript;
            }
            if (typeof opts.onResultat === "function") {
                opts.onResultat(transcription.trim(), e.results[e.results.length - 1].isFinal);
            }
        };
        reconnaissanceActive.onerror = function (e) {
            if (typeof opts.onErreur === "function") opts.onErreur(e.error);
        };
        reconnaissanceActive.onend = function () {
            if (typeof opts.onFin === "function") opts.onFin();
        };
        reconnaissanceActive.start();
        return reconnaissanceActive;
    }

    function arreterDictee() {
        if (reconnaissanceActive) {
            try { reconnaissanceActive.stop(); } catch (e) {}
            reconnaissanceActive = null;
        }
    }

    function suspendreSoustitres(suspendre) {
        soustitresSuspendus = !!suspendre;
        actualiserBarreBas();
    }

    function afficherMessageCourt(texte, dureeMs) {
        creerBandeau();
        if (bandeau) bandeau.classList.add("lmdc-bandeau-visible");
        if (chronoMessage) clearTimeout(chronoMessage);
        lectureActive = true;
        soustitresSuspendus = false;
        texteCourant = texte || "";
        actualiserBarreBas();
        chronoMessage = setTimeout(function () {
            chronoMessage = null;
            lectureActive = false;
            texteCourant = "";
            actualiserBarreBas();
        }, dureeMs || 3500);
    }

    function arreterEtMasquer() {
        nettoyerPistesActuelles();
        callbacks = {};
        actualiserBarreBas();
        if (btnPause) btnPause.textContent = "Lire";
    }

   function afficherBandeauDesOuverture() {
        creerBandeau();
        if (bandeau) bandeau.classList.add("lmdc-bandeau-visible");
        if (btnPause && !lectureActive) btnPause.textContent = "Lire";
    }
    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", afficherBandeauDesOuverture);
    } else {
        afficherBandeauDesOuverture();
    }
    window.LMDCAudioUI = {
        demarrer: demarrer,
        arreterEtMasquer: arreterEtMasquer,
        suspendreSoustitres: suspendreSoustitres,
        afficherMessageCourt: afficherMessageCourt,
        parlerTexte: parlerTexte,
        ecouterDictee: ecouterDictee,
        arreterDictee: arreterDictee
    };
})();
