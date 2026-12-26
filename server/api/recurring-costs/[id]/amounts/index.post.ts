import { createAmountSchema, idParamsSchema } from '~~/shared/utils/validation'
import { createAmount } from '~~/server/utils/costs'

export default defineEventHandler(async (event) => {
    const { id } = await getValidatedRouterParams(event, idParamsSchema.parse)
    const body = await readValidatedBody(event, createAmountSchema.parse)
    const updated = await createAmount(id, body)
    if (!updated) {
        throw createError({ statusCode: 404, statusMessage: 'Not found' })
    }
    return updated
})
