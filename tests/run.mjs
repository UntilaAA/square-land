// Запуск всех тестов костяка: node tests/run.mjs (npm test)
const suites = ['smoke.mjs', 'lines.mjs', 'scoring.mjs'];
for (const s of suites) {
  await import(`./${s}`);
}
console.log('\nВсе тестовые наборы пройдены ✔');
