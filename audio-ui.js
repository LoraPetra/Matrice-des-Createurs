/* =========================================================
   MOTEUR COMMUN AUDIO & ACCESSIBILITÉ — LA MATRICE DES CRÉATEURS
   Fichier : audio-ui.js (Bandeau permanent + Sous-titres + Voix)
   ========================================================= */

(function () {
    const VITESSES = [1.0, 0.85, 0.75, 1.15];
    let indexVitesse = 0;
    let soustitresActifs = true;
    let sonActif = true;

    let bandeau = null;
    let btnReculer = null;
    let btnPlayPause = null;
    let btnStop = null;
    let btnAvancer = null;
    let btnVitesse = null;
    let btnSoustitres = null;
    let btnSon = null;
    let annonceurLecteurEcran = null;

    let configActuelle = null;
    let audioCourant = null;
    let paliersAudio = [];
    let phrasesCourantes = [];
    let indexPhrase = 0;
    let enPause = false;
    let estArrete = true;
    let modeLecture = "aucun";
    let chronoPhrase = null;
    let jetonSession = 0;

    function annoncerAuxLecteurs(message) {
        if (!annonceurLecteurEcran) return;
        annonceurLecteurEcran.textContent = "";
        setTimeout(function () {
            annonceurLecteurEcran.textContent = message;
        }, 30);
    }

    function creerBandeauSiAbsent() {
        if (bandeau || !document.body) return;

        bandeau = document.createElement("nav");
        bandeau.className = "bandeau-audio-lmdc";
        bandeau.setAttribute("aria-label", "Contrôles de la voix et des sous-titres");

        btnReculer = document.createElement("button");
        btnReculer.type = "button";
        btnReculer.className = "btn-audio-lmdc";
        btnReculer.textContent = "<<";
        btnReculer.title = "Phrase précédente";
        btnReculer.setAttribute("aria-label", "Revenir à la phrase précédente");

        btnPlayPause = document.createElement("button");
        btnPlayPause.type = "button";
        btnPlayPause.className = "btn-audio-lmdc";
        btnPlayPause.textContent = "Pause";
        btnPlayPause.title = "Mettre en pause ou reprendre";
        btnPlayPause.setAttribute("aria-label", "Mettre la voix en pause");

        btnStop = document.createElement("button");
        btnStop.type = "button";
        btnStop.className = "btn-audio-lmdc";
        btnStop.textContent = "Stop";
        btnStop.title = "Arrêter la lecture";
        btnStop.setAttribute("aria-label", "Arrêter la lecture");

        btnAvancer = document.createElement("button");
        btnAvancer.type = "button";
        btnAvancer.className = "btn-audio-lmdc";
        btnAvancer.textContent = ">>";
        btnAvancer.title = "Phrase suivante";
        btnAvancer.setAttribute("aria-label", "Passer à la phrase suivante");

        btnVitesse = document.createElement("button");
        btnVitesse.type = "button";
        btnVitesse.className = "btn-audio-lmdc";
        btnVitesse.textContent = "1.00x";
        btnVitesse.title = "Changer la vitesse de la voix";
        btnVitesse.setAttribute("aria-label", "Vitesse de la voix : 1.00 fois");

        btnSoustitres = document.createElement("button");
        btnSoustitres.type = "button";
        btnSoustitres.className = "btn-audio-lmdc";
        btnSoustitres.textContent = "CC";
        btnSoustitres.title = "Afficher ou masquer les sous-titres";
        btnSoustitres.setAttribute("aria-label", "Sous-titres activés");
        btnSoustitres.setAttribute("aria-pressed", "true");

        btnSon = document.createElement("button");
        btnSon.type = "button";
        btnSon.className = "btn-audio-lmdc";
        btnSon.textContent = "Son";
        btnSon.title = "Activer ou couper la voix";
        btnSon.setAttribute("aria-label", "Voix activée");
        btnSon.setAttribute("aria-pressed", "true");

        annonceurLecteurEcran = document.createElement("div");
        annonceurLecteurEcran.className = "sr-only";
        annonceurLecteurEcran.setAttribute("aria-live", "polite");

        bandeau.appendChild(btnReculer);
        bandeau.appendChild(btnPlayPause);
        bandeau.appendChild(btnStop);
        bandeau.appendChild(btnAvancer);
        bandeau.appendChild(btnVitesse);
        bandeau.appendChild(btnSoustitres);
        bandeau.appendChild(btnSon);
        document.body.appendChild(bandeau);
        document.body.appendChild(annonceurLecteurEcran);

        btnReculer.addEventListener("click", reculerPhrase);
        btnPlayPause.addEventListener("click", basculerPlayPause);
        btnStop.addEventListener("click", stopperLecture);
        btnAvancer.addEventListener("click", avancerPhrase);
        btnVitesse.addEventListener("click", changerVitesse);
        btnSoustitres.addEventListener("click", basculerSoustitres);
        btnSon.addEventListener("click", basculerSon);
    }

    function appliquerVisibiliteSoustitres() {
        if (!configActuelle || !configActuelle.zoneSoustitres) return;
        configActuelle.zoneSoustitres.setAttribute("aria-live", "polite");
        if (soustitresActifs) {
            configActuelle.zoneSoustitres.classList.remove("soustitres-masques");
        } else {
            configActuelle.zoneSoustitres.classList.add("soustitres-masques");
        }
    }

    function ecrireSoustitre(texte) {
        if (!configActuelle || !configActuelle.zoneSoustitres) return;
        appliquerVisibiliteSoustitres();
        if (configActuelle.zoneSoustitres.textContent !== texte) {
            configActuelle.zoneSoustitres.textContent = texte;
        }
    }

    function mettreAJourBoutonPlayPause() {
        if (!btnPlayPause) return;
        if (enPause || estArrete) {
            btnPlayPause.textContent = "Lire";
            btnPlayPause.setAttribute("aria-label", "Lancer ou reprendre la lecture");
        } else {
            btnPlayPause.textContent = "Pause";
            btnPlayPause.setAttribute("aria-label", "Mettre la voix en pause");
        }
    }

    function nettoyerFluxActif() {
        jetonSession++;
        if (chronoPhrase) {
            clearTimeout(chronoPhrase);
            chronoPhrase = null;
        }
        if ("speechSynthesis" in window) {
            window.speechSynthesis.cancel();
        }
        if (audioCourant) {
            audioCourant.removeEventListener("timeupdate", surProgressionMp3);
            audioCourant.removeEventListener("ended", surFinMp3);
            audioCourant.pause();
        }
    }

    function terminerNaturellement() {
        nettoyerFluxActif();
        estArrete = true;
        enPause = false;
        mettreAJourBoutonPlayPause();
        if (configActuelle && typeof configActuelle.onEnded === "function") {
            configActuelle.onEnded();
        }
    }

    function surProgressionMp3() {
        if (!audioCourant || !audioCourant.duration || isNaN(audioCourant.duration)) return;
        const ratio = audioCourant.currentTime / audioCourant.duration;
        for (let i = 0; i < paliersAudio.length; i++) {
            if (ratio >= paliersAudio[i].debut && ratio <= paliersAudio[i].fin) {
                indexPhrase = i;
                ecrireSoustitre(paliersAudio[i].texte);
                break;
            }
        }
    }

    function surFinMp3() {
        terminerNaturellement();
    }

    function lirePhraseCourante() {
        if (indexPhrase >= phrasesCourantes.length) {
            terminerNaturellement();
            return;
        }

        const monJeton = ++jetonSession;
        const texte = phrasesCourantes[indexPhrase];
        ecrireSoustitre(texte);

        if (chronoPhrase) {
            clearTimeout(chronoPhrase);
            chronoPhrase = null;
        }

        const dureeSecours = Math.max(
            2600,
            Math.round((texte.length * 65) / VITESSES[indexVitesse])
        );

        if (!sonActif || !("speechSynthesis" in window)) {
            chronoPhrase = setTimeout(function () {
                if (monJeton !== jetonSession || enPause || estArrete) return;
                indexPhrase++;
                lirePhraseCourante();
            }, dureeSecours);
            return;
        }

        window.speechSynthesis.cancel();
        const parole = new SpeechSynthesisUtterance(texte);
        parole.lang = (configActuelle && configActuelle.langue) || "fr-FR";
        parole.rate = VITESSES[indexVitesse];

        let dejaAvance = false;
        function passerSuivante() {
            if (dejaAvance || monJeton !== jetonSession || enPause || estArrete) return;
            dejaAvance = true;
            if (chronoPhrase) {
                clearTimeout(chronoPhrase);
                chronoPhrase = null;
            }
            indexPhrase++;
            lirePhraseCourante();
        }

        parole.onend = passerSuivante;
        parole.onerror = passerSuivante;
        chronoPhrase = setTimeout(passerSuivante, dureeSecours + 4000);

        window.speechSynthesis.speak(parole);
    }

    function demarrerModePhrases() {
        modeLecture = "phrases";
        enPause = false;
        estArrete = false;
        mettreAJourBoutonPlayPause();
        lirePhraseCourante();
    }

    function demarrerModeMp3() {
        modeLecture = "mp3";
        enPause = false;
        estArrete = false;
        mettreAJourBoutonPlayPause();

        const total = phrasesCourantes.reduce(function (acc, p) {
            return acc + p.length;
        }, 0) || 1;
        let cumul = 0;
        paliersAudio = phrasesCourantes.map(function (p) {
            const debut = cumul / total;
            cumul += p.length;
            return { texte: p, debut: debut, fin: cumul / total };
        });

        audioCourant = configActuelle.audioElement || new Audio(configActuelle.audioSrc);
        audioCourant.playbackRate = VITESSES[indexVitesse];
        audioCourant.muted = !sonActif;
        audioCourant.currentTime = 0;

        audioCourant.addEventListener("timeupdate", surProgressionMp3);
        audioCourant.addEventListener("ended", surFinMp3);

        ecrireSoustitre(phrasesCourantes[0] || "");

        audioCourant.play().catch(function () {
            audioCourant.removeEventListener("timeupdate", surProgressionMp3);
            audioCourant.removeEventListener("ended", surFinMp3);
            audioCourant = null;
            demarrerModePhrases();
        });
    }

    function basculerPlayPause() {
        if (!configActuelle) return;

        if (estArrete) {
            indexPhrase = 0;
            if (configActuelle.audioElement || configActuelle.audioSrc) {
                demarrerModeMp3();
            } else {
                demarrerModePhrases();
            }
            if (typeof configActuelle.onResume === "function") configActuelle.onResume();
            return;
        }

        if (!enPause) {
            enPause = true;
            jetonSession++;
            if (chronoPhrase) {
                clearTimeout(chronoPhrase);
                chronoPhrase = null;
            }
            if (modeLecture === "mp3" && audioCourant) {
                audioCourant.pause();
            } else if ("speechSynthesis" in window) {
                window.speechSynthesis.cancel();
            }
            mettreAJourBoutonPlayPause();
            if (typeof configActuelle.onPause === "function") configActuelle.onPause();
        } else {
            enPause = false;
            mettreAJourBoutonPlayPause();
            if (modeLecture === "mp3" && audioCourant) {
                audioCourant.play().catch(function () {});
            } else {
                lirePhraseCourante();
            }
            if (typeof configActuelle.onResume === "function") configActuelle.onResume();
        }
    }

    function stopperLecture() {
        if (!configActuelle) return;
        nettoyerFluxActif();
        estArrete = true;
        enPause = false;
        indexPhrase = 0;
        if (audioCourant) {
            audioCourant.currentTime = 0;
        }
        ecrireSoustitre(phrasesCourantes[0] || "");
        mettreAJourBoutonPlayPause();
        if (typeof configActuelle.onStop === "function") configActuelle.onStop();
    }

    function reculerPhrase() {
        if (!configActuelle || phrasesCourantes.length === 0) return;

        if (modeLecture === "mp3" && audioCourant && audioCourant.duration) {
            const debutActuel = paliersAudio[indexPhrase].debut * audioCourant.duration;
            if (audioCourant.currentTime - debutActuel > 1.8) {
                audioCourant.currentTime = debutActuel;
            } else {
                indexPhrase = Math.max(0, indexPhrase - 1);
                audioCourant.currentTime = paliersAudio[indexPhrase].debut * audioCourant.duration;
            }
            ecrireSoustitre(paliersAudio[indexPhrase].texte);
            if (estArrete || enPause) {
                estArrete = false;
                enPause = false;
                mettreAJourBoutonPlayPause();
                audioCourant.play().catch(function () {});
            }
            return;
        }

        indexPhrase = estArrete ? Math.max(0, phrasesCourantes.length - 1) : Math.max(0, indexPhrase - 1);
        estArrete = false;
        enPause = false;
        mettreAJourBoutonPlayPause();
        lirePhraseCourante();
    }

    function avancerPhrase() {
        if (!configActuelle || phrasesCourantes.length === 0) return;

        if (indexPhrase >= phrasesCourantes.length - 1) {
            terminerNaturellement();
            return;
        }

        indexPhrase++;
        if (modeLecture === "mp3" && audioCourant && audioCourant.duration) {
            audioCourant.currentTime = paliersAudio[indexPhrase].debut * audioCourant.duration;
            ecrireSoustitre(paliersAudio[indexPhrase].texte);
            return;
        }

        if (!enPause && !estArrete) {
            lirePhraseCourante();
        } else {
            ecrireSoustitre(phrasesCourantes[indexPhrase]);
        }
    }

    function changerVitesse() {
        indexVitesse = (indexVitesse + 1) % VITESSES.length;
        const v = VITESSES[indexVitesse];
        const texteVitesse = v.toFixed(2) + "x";
        btnVitesse.textContent = texteVitesse;
        btnVitesse.setAttribute("aria-label", "Vitesse de la voix : " + texteVitesse);
        annoncerAuxLecteurs("Vitesse réglée sur " + texteVitesse);

        if (modeLecture === "mp3" && audioCourant) {
            audioCourant.playbackRate = v;
        } else if (modeLecture === "phrases" && !enPause && !estArrete) {
            lirePhraseCourante();
        }
    }

    function basculerSoustitres() {
        soustitresActifs = !soustitresActifs;
        btnSoustitres.classList.toggle("etat-coupe", !soustitresActifs);
        btnSoustitres.setAttribute("aria-pressed", soustitresActifs ? "true" : "false");
        btnSoustitres.setAttribute(
            "aria-label",
            soustitresActifs ? "Sous-titres activés" : "Sous-titres masqués"
        );
        appliquerVisibiliteSoustitres();
        annoncerAuxLecteurs(soustitresActifs ? "Sous-titres affichés" : "Sous-titres masqués");
    }

    function basculerSon() {
        sonActif = !sonActif;
        btnSon.classList.toggle("etat-coupe", !sonActif);
        btnSon.setAttribute("aria-pressed", sonActif ? "true" : "false");
        btnSon.setAttribute("aria-label", sonActif ? "Voix activée" : "Voix coupée");
        annoncerAuxLecteurs(sonActif ? "Voix activée" : "Voix coupée");

        if (modeLecture === "mp3" && audioCourant) {
            audioCourant.muted = !sonActif;
        } else if (modeLecture === "phrases" && !enPause && !estArrete) {
            lirePhraseCourante();
        }
    }

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", creerBandeauSiAbsent);
    } else {
        creerBandeauSiAbsent();
    }

    window.LMDCAudioUI = {
        demarrer: function (options) {
            creerBandeauSiAbsent();
            nettoyerFluxActif();
            configActuelle = options || {};
            phrasesCourantes = configActuelle.phrases || [];
            indexPhrase = 0;
            audioCourant = null;
            bandeau.classList.add("bandeau-actif");
            appliquerVisibiliteSoustitres();

            if (configActuelle.audioElement || configActuelle.audioSrc) {
                demarrerModeMp3();
            } else {
                demarrerModePhrases();
            }
        },
        arreterEtMasquer: function () {
            nettoyerFluxActif();
            estArrete = true;
            enPause = false;
            if (audioCourant) {
                audioCourant.currentTime = 0;
                audioCourant = null;
            }
            configActuelle = null;
            if (bandeau) {
                bandeau.classList.remove("bandeau-actif");
            }
        }
    };
})();
