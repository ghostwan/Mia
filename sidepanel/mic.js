// Le panneau latéral ne peut pas afficher la demande d'accès au micro : cet onglet la fait à sa place.
navigator.mediaDevices.getUserMedia({ audio: true }).then((stream) => {
  stream.getTracks().forEach((t) => t.stop());
  document.getElementById('msg').textContent = 'Micro autorisé. Revenez au chat de Mia et cliquez sur le micro.';
  setTimeout(() => window.close(), 1500);
}, () => {
  document.getElementById('msg').textContent = "Micro refusé : autorisez-le avec l'icône à gauche de la barre d'adresse, puis rechargez cette page.";
});
