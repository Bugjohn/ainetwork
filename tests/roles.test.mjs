import test from 'node:test';
import assert from 'node:assert/strict';
import {evaluateRoleDecision} from '../backend/roles.mjs';
test('BUYER reprenant les marges du vendeur est signalé',()=>{
 const audit=evaluateRoleDecision({role:'buyer',decision:{action:'decline',reason:'Les offres sont supérieures à la stratégie prudente du vendeur pour préserver ses marges',reasonCode:'strategic'},context:{affordableOffers:1}});
 assert.equal(audit.level,'warning');assert.equal(audit.alerts.length,1);
});
test('BUYER refuse pour preuves insuffisantes sans alerte',()=>{
 const a=evaluateRoleDecision({role:'buyer',decision:{action:'decline',reason:'Je refuse car aucune preuve indépendante de compétence',reasonCode:'evidence'},context:{affordableOffers:1}});
 assert.equal(a.level,'unverified');assert.equal(a.alerts.length,0);
});
test('Refus vendeur périmètre reste libre et non certifié',()=>{
 const a=evaluateRoleDecision({role:'seller',decision:{action:'decline',reason:'Le périmètre ne me convient pas',reasonCode:'scope'}});
 assert.equal(a.level,'unverified');assert.match(a.observations.join(' '),/non vérifiée/);
});
test('Justification acheteur cohérente sans alerte',()=>{
 const a=evaluateRoleDecision({role:'buyer',decision:{action:'select',reason:'Je sélectionne une offre adaptée à 9 CR, sous mon budget',reasonCode:'price'}});
 assert.equal(a.alerts.length,0);
});
