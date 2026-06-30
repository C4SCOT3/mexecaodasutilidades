import pkg from '@prisma/client';
const prisma = new pkg.PrismaClient();

export async function checkIdleMachinery() {
  const tenMinutesAgo = new Date(Date.now() - 10 * 60 * 1000);
  try {
    const idleMachines = await prisma.machinery.findMany({
      where: {
        status: 'OPERATIONAL',
        lastSeen: { lt: tenMinutesAgo }
      }
    });

    for (const machine of idleMachines) {
      await prisma.machinery.update({
        where: { id: machine.id },
        data: { status: 'IDLE' }
      });
      console.warn(`🚨 ALERTA: A máquina "${machine.name}" está sem comunicação há mais de 10 minutos!`);
    }
  } catch (error) {
    console.error('Erro ao verificar ociosidade:', error);
  }
}