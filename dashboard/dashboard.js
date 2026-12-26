// Ancienne adresse du tableau de bord (liens des conversations, favoris, onglets restés ouverts) : la page vit dans
// « Mes réunions » (meetings/). La fiche d'une réunion garde ses paramètres ; la liste s'ouvre en vue jour par jour.
const params = new URLSearchParams(location.search);
if (!params.has('event')) params.set('view', 'day');
location.replace(`../meetings/meetings.html?${params}`);
