import { amountParamsSchema } from '~~/shared/utils/validation'
import { deleteAmount } from '~~/server/utils/costs'

export default defineEventHandler(async (event) => {
    const { id, month } = await getValidatedRouterParams(event, amountParamsSchema.parse)

    if (!(await deleteAmount(id, month))) {
        throw createError({ statusCode: 404, statusMessage: 'Not found' })
    }
    setResponseStatus(event, 204)
})
