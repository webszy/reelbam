import { MapperRegistry } from './mappers.ts'
import { falVideoMapper, klingImageMapper } from './providers/kling.ts'

export const videoMappers = new MapperRegistry([klingImageMapper], [falVideoMapper])
