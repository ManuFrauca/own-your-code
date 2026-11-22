# Trigger queries

Each skill: 8 queries that should trigger it, 8 that should not.

## activate

Should trigger:
1. set this up in this repo
2. activate own-your-code here
3. keep a record of my questions in this project
4. I want own-your-code to remember pending questions in this repository
5. enable own-your-code but only warn me before pushing
6. activa own-your-code en este proyecto
7. configúralo en este repo y compartido con el equipo
8. we deploy with `make release`, ask me before it too

Should not trigger:
1. review my code
2. what's pending from earlier?
3. I have a client meeting tomorrow about this
4. set up a CI pipeline for this repo
5. install the dependencies
6. explain how the login works
7. initialize a new git repository
8. añade un test para este módulo

## pending

Should trigger:
1. what's pending?
2. ask me what I skipped
3. let's go through the questions before I push
4. I'm about to ship, anything open?
5. my push was stopped by pending questions
6. repasemos lo pendiente antes de subir a producción
7. qué me falta por entender de lo que hemos hecho
8. clear my open questions

Should not trigger:
1. review my code
2. I have a client meeting tomorrow about this
3. set this up in this repo
4. push my changes
5. list the TODOs in the code
6. what are the open pull requests?
7. mañana presento esto a mi jefe
8. fix the failing test

## rehearse

Should trigger:
1. I have a client meeting tomorrow about this
2. I have to present this to my manager on Thursday
3. prepare me to defend this to my professor
4. quiz me like an investor would before the demo
5. my teammate is taking over, help me explain it to them
6. tengo reunión con el cliente el jueves, prepárame
7. mañana presento esto a mi jefe
8. give me a cheat sheet for the demo

Should not trigger:
1. review my code
2. what's pending?
3. set this up in this repo
4. write the presentation slides
5. schedule a meeting with the client
6. summarize this meeting transcript
7. write an email to my manager
8. explícame cómo funciona este módulo

Results: pending — run by the maintainer
