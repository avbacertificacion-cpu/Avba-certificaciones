# `js/conexion.js`

Lo que une a las plantas al iniciar sesión (`login.html`). **Es el mismo archivo en todas** (`conexion/iguales.txt`).

`window.CA_CONEXION`: `sesionDe` (lo que se guarda de una sesión: lo que contestó el servidor de su planta, completo), `abrirEnLasOtras` (la cuenta que ve varias plantas
abre también su sesión en ellas, cada una con el prefijo de su planta; sólo en un navegador; si alguna no contesta en 8 s, al abrirla pide entrar; donde ese
navegador tiene la sesión de otra persona, no la toca) y `entrarEnOtraPlanta` (`OTRA_PLANTA`: entra a la planta de la cuenta, a la página que diga el
`js/destinos.js` de ESA planta, y en la app de ATC la tableta queda de ésa; la app propia de una planta no deja entrar a las de otra). Siempre con el inicio de sesión de la otra planta; la contraseña nunca se guarda. Cuidados 18 y 33.
